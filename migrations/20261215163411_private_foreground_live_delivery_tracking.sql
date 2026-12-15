-- One explicit sharing session and one last position per mutually accepted request.
create table private.tracking_sessions (
  request_id uuid primary key references public.delivery_requests(id) on delete cascade,
  driver_id text not null,
  session_id uuid not null default gen_random_uuid(),
  expires_at timestamptz not null
);
alter table private.tracking_sessions enable row level security;
revoke all on private.tracking_sessions from public, anon, authenticated;
create index tracking_sessions_expiry_idx on private.tracking_sessions(expires_at);

create table public.delivery_locations (
  request_id uuid primary key references private.tracking_sessions(request_id) on delete cascade,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  accuracy_m double precision not null check (accuracy_m between 0 and 10000),
  observed_at timestamptz not null,
  recorded_at timestamptz not null,
  expires_at timestamptz not null
);
alter table public.delivery_locations enable row level security;
create policy "locations_read_accepted_parties" on public.delivery_locations for select to authenticated using (
  expires_at > clock_timestamp() and exists(
    select 1 from public.delivery_requests r where r.id=request_id and r.handshake_status='accepted_by_both'
      and r.sender_accepted and r.driver_accepted and (r.owner_id=(select auth.uid()) or exists(
        select 1 from public.return_legs l where l.id=r.matched_leg_id and l.owner_id=(select auth.uid())
      ))
  )
);
grant select on public.delivery_locations to authenticated;

-- Request-first locking serializes publishing, stopping and terminal transitions without the pilot-wide booking lock.
create function private.tracking_request(p_request_id uuid,p_active boolean) returns public.delivery_requests
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); r public.delivery_requests;
begin
  select * into r from public.delivery_requests where id=p_request_id for update;
  if not found or not exists(select 1 from public.return_legs where id=coalesce(r.matched_leg_id,r.cancelled_leg_id) and owner_id=uid)
    or (p_active and (r.handshake_status<>'accepted_by_both' or not r.sender_accepted or not r.driver_accepted)) then
    raise exception 'accepted_driver_required' using errcode='42501';
  end if;
  return r;
end $$;
revoke all on function private.tracking_request(uuid,boolean) from public;

create function public.start_delivery_tracking(p_request_id uuid) returns uuid
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.delivery_requests; result uuid;
begin
  r := private.tracking_request(p_request_id,true);
  delete from private.tracking_sessions where request_id=r.id;
  insert into private.tracking_sessions(request_id,driver_id,expires_at)
    values(r.id,private.require_uid(),clock_timestamp()+interval '5 minutes') returning session_id into result;
  return result;
end $$;

create function public.publish_delivery_location(p_request_id uuid,p_session_id uuid,p_latitude double precision,
  p_longitude double precision,p_accuracy_m double precision,p_observed_at timestamptz) returns timestamptz
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.delivery_requests; s private.tracking_sessions; previous public.delivery_locations; received timestamptz; deadline timestamptz;
begin
  r := private.tracking_request(p_request_id,true);
  received := clock_timestamp();
  if p_latitude is null or p_longitude is null or p_accuracy_m is null
    or not (p_latitude between -90 and 90 and p_longitude between -180 and 180 and p_accuracy_m between 0 and 10000) then
    raise exception 'invalid_tracking_position' using errcode='22023';
  end if;
  if p_observed_at is null or p_observed_at < received-interval '60 seconds' or p_observed_at > received+interval '30 seconds' then
    raise exception 'invalid_tracking_time' using errcode='22023';
  end if;
  select * into s from private.tracking_sessions where request_id=r.id;
  if not found or s.session_id is distinct from p_session_id or s.driver_id<>private.require_uid() or s.expires_at<=received then
    raise exception 'tracking_session_inactive' using errcode='42501';
  end if;
  select * into previous from public.delivery_locations where request_id=r.id;
  if found then
    if received-previous.recorded_at<interval '5 seconds' then raise exception 'tracking_rate_limited' using errcode='22023'; end if;
    if p_observed_at<=previous.observed_at then raise exception 'tracking_time_not_newer' using errcode='22023'; end if;
  end if;
  deadline := received+interval '5 minutes';
  update private.tracking_sessions set expires_at=deadline where request_id=r.id;
  insert into public.delivery_locations(request_id,latitude,longitude,accuracy_m,observed_at,recorded_at,expires_at)
    values(r.id,p_latitude,p_longitude,p_accuracy_m,p_observed_at,received,deadline)
    on conflict(request_id) do update set latitude=excluded.latitude,longitude=excluded.longitude,accuracy_m=excluded.accuracy_m,
      observed_at=excluded.observed_at,recorded_at=excluded.recorded_at,expires_at=excluded.expires_at;
  return deadline;
end $$;

-- A nonce protects automatic old-tab cleanup; explicit Stop without a nonce revokes any session for this request.
create function public.stop_delivery_tracking(p_request_id uuid,p_session_id uuid default null) returns boolean
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.delivery_requests;
begin
  r := private.tracking_request(p_request_id,false);
  if p_session_id is not null and exists(select 1 from private.tracking_sessions where request_id=r.id and session_id<>p_session_id) then
    return false;
  end if;
  delete from private.tracking_sessions where request_id=r.id;
  return true;
end $$;
revoke all on function public.start_delivery_tracking(uuid),
  public.publish_delivery_location(uuid,uuid,double precision,double precision,double precision,timestamptz),
  public.stop_delivery_tracking(uuid,uuid) from public;
grant execute on function public.start_delivery_tracking(uuid),
  public.publish_delivery_location(uuid,uuid,double precision,double precision,double precision,timestamptz),
  public.stop_delivery_tracking(uuid,uuid) to authenticated;

create function public.delivery_tracking_for_request(p_request_id uuid) returns jsonb
  language plpgsql stable security invoker set search_path = public, extensions, pg_temp
as $$
declare r public.delivery_requests; result jsonb; uid text := auth.uid();
begin
  select * into r from public.delivery_requests where id=p_request_id;
  if uid is null or not found or (r.owner_id<>uid and not exists(select 1 from public.return_legs where id=r.matched_leg_id and owner_id=uid)) then
    raise exception 'unlocked_party_required' using errcode='42501';
  end if;
  select to_jsonb(p) into result from (
    select d.latitude,d.longitude,d.accuracy_m,d.observed_at,d.recorded_at,d.expires_at,
      st_y(r.pickup::geometry) pickup_latitude,st_x(r.pickup::geometry) pickup_longitude,
      st_y(r.dropoff::geometry) dropoff_latitude,st_x(r.dropoff::geometry) dropoff_longitude
    from public.delivery_locations d where d.request_id=r.id
  ) p;
  return jsonb_build_object('active',r.handshake_status='accepted_by_both' and r.sender_accepted and r.driver_accepted,'position',result);
end $$;
revoke all on function public.delivery_tracking_for_request(uuid) from public;
grant execute on function public.delivery_tracking_for_request(uuid) to authenticated;

create function private.clear_terminal_tracking() returns trigger
  language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if new.handshake_status<>'accepted_by_both' or not new.sender_accepted or not new.driver_accepted
    or new.matched_leg_id is distinct from old.matched_leg_id or new.owner_id is distinct from old.owner_id then
    delete from private.tracking_sessions where request_id=new.id;
  end if;
  return new;
end $$;
revoke all on function private.clear_terminal_tracking() from public;
create trigger delivery_tracking_terminal_cleanup after update of handshake_status,matched_leg_id,sender_accepted,driver_accepted,owner_id
  on public.delivery_requests for each row execute function private.clear_terminal_tracking();

-- Reuse the existing service-role nightly RPC; no new scheduler or resource is created.
alter function public.refresh_ledger_rollups() rename to refresh_ledger_rollups_before_tracking;
alter function public.refresh_ledger_rollups_before_tracking() set schema private;
revoke all on function private.refresh_ledger_rollups_before_tracking() from public, authenticated, service_role;
create function public.refresh_ledger_rollups() returns jsonb
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare result jsonb;
begin
  result := private.refresh_ledger_rollups_before_tracking();
  delete from private.tracking_sessions where expires_at<=clock_timestamp();
  return result;
end $$;
revoke all on function public.refresh_ledger_rollups() from public;
grant execute on function public.refresh_ledger_rollups() to service_role;

