-- Driver stop-by-stop run-sheet and one trip-level GPS share per return leg.

-- The next physical action on a trip, limited to mutually accepted loads, in the fixed route order of private.plan_leg().
create function private.leg_next_stop(p_leg_id uuid)
  returns table(request_id uuid, stage text)
  language sql stable security definer set search_path = public, extensions, pg_temp
as $$
  select s.request_id, s.stage
  from private.plan_leg(p_leg_id) with ordinality as s(request_id, stage, eta, done_at, zone, issue, ord)
  join public.delivery_requests r on r.id = s.request_id
  where r.handshake_status = 'accepted_by_both' and r.sender_accepted and r.driver_accepted
    and ((s.stage = 'pickup' and r.handoff_pickup_key is null) or (s.stage = 'delivery' and r.handoff_dropoff_key is null))
  order by s.ord
  limit 1
$$;
revoke all on function private.leg_next_stop(uuid) from public;

-- Exact coordinates and notes are included only for stops whose loop is mutually accepted; proposed loads stay zone-only.
create function public.driver_run_sheet(p_leg_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, extensions, pg_temp
as $$
declare uid text := private.require_uid(); l public.return_legs; next_request uuid; next_stage text; result jsonb;
begin
  select * into l from public.return_legs where id = p_leg_id and owner_id = uid;
  if not found then raise exception 'leg_not_found' using errcode = '42501'; end if;
  select n.request_id, n.stage into next_request, next_stage from private.leg_next_stop(l.id) n;
  select jsonb_build_object(
    'leg_id', l.id, 'depart_at', l.depart_at, 'status', l.status, 'booking_locked', l.booking_locked,
    'delivered_count', (select count(*) from public.delivery_requests d where d.matched_leg_id = l.id and d.handshake_status = 'delivered'),
    'next', case when next_request is null then null else jsonb_build_object('request_id', next_request, 'stage', next_stage) end,
    'stops', coalesce(jsonb_agg(q.stop order by q.ord), '[]'::jsonb)
  ) into result
  from (
    select s.ord,
      jsonb_build_object(
        'sequence', s.ord, 'request_id', s.request_id, 'stage', s.stage, 'eta', s.eta, 'done_at', s.done_at, 'zone', s.zone,
        'issue', s.issue, 'status', r.handshake_status, 'payload_kg', r.payload_kg, 'unlocked', u.unlocked,
        'completed', case when s.stage = 'pickup' then r.handoff_pickup_key is not null else r.handoff_dropoff_key is not null end,
        'state', case when not u.unlocked then 'locked'
          when (case when s.stage = 'pickup' then r.handoff_pickup_key is not null else r.handoff_dropoff_key is not null end) then 'done'
          when s.request_id = next_request and s.stage = next_stage then 'next' else 'upcoming' end
      ) || case when u.unlocked then jsonb_build_object(
        'latitude', st_y((case when s.stage = 'pickup' then r.pickup else r.dropoff end)::geometry),
        'longitude', st_x((case when s.stage = 'pickup' then r.pickup else r.dropoff end)::geometry),
        'handling_note', r.handling_note, 'loading_required', r.require_loading_check,
        'loading_checked', exists(select 1 from public.loading_checks c where c.request_id = r.id),
        'recipient_code_required', r.require_recipient_code, 'photo_recorded',
        case when s.stage = 'pickup' then r.handoff_pickup_key is not null else r.handoff_dropoff_key is not null end
      ) else '{}'::jsonb end as stop
    from private.plan_leg(l.id) with ordinality as s(request_id, stage, eta, done_at, zone, issue, ord)
    join public.delivery_requests r on r.id = s.request_id
    cross join lateral (select r.handshake_status = 'accepted_by_both' and r.sender_accepted and r.driver_accepted as unlocked) u
  ) q;
  return result;
end $$;
revoke all on function public.driver_run_sheet(uuid) from public;
grant execute on function public.driver_run_sheet(uuid) to authenticated;

-- One sharing session and one last position per return leg (not per delivery).
create table private.trip_tracking_sessions (
  leg_id uuid primary key references public.return_legs(id) on delete cascade,
  driver_id text not null,
  session_id uuid not null default gen_random_uuid(),
  expires_at timestamptz not null
);
create table private.trip_locations (
  leg_id uuid primary key references private.trip_tracking_sessions(leg_id) on delete cascade,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  accuracy_m double precision not null check (accuracy_m between 0 and 10000),
  observed_at timestamptz not null,
  recorded_at timestamptz not null,
  expires_at timestamptz not null
);
alter table private.trip_tracking_sessions enable row level security;
alter table private.trip_locations enable row level security;
revoke all on private.trip_tracking_sessions, private.trip_locations from public, anon, authenticated;
create index trip_tracking_sessions_expiry_idx on private.trip_tracking_sessions(expires_at);

create function private.leg_has_active_load(p_leg_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp
as $$
  select exists(select 1 from public.delivery_requests r where r.matched_leg_id = p_leg_id
    and r.handshake_status = 'accepted_by_both' and r.sender_accepted and r.driver_accepted)
$$;
revoke all on function private.leg_has_active_load(uuid) from public;

create function private.trip_leg(p_leg_id uuid, p_active boolean) returns public.return_legs
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); l public.return_legs;
begin
  select * into l from public.return_legs where id = p_leg_id and owner_id = uid for update;
  if not found or (p_active and (l.status <> 'open' or not private.leg_has_active_load(l.id))) then
    raise exception 'accepted_load_required' using errcode = '42501';
  end if;
  return l;
end $$;
revoke all on function private.trip_leg(uuid, boolean) from public;

create function public.start_trip_tracking(p_leg_id uuid) returns uuid
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare l public.return_legs; result uuid;
begin
  l := private.trip_leg(p_leg_id, true);
  delete from private.trip_tracking_sessions where leg_id = l.id;
  insert into private.trip_tracking_sessions(leg_id, driver_id, expires_at)
    values(l.id, private.require_uid(), clock_timestamp() + interval '5 minutes') returning session_id into result;
  return result;
end $$;

create function public.publish_trip_location(p_leg_id uuid, p_session_id uuid, p_latitude double precision,
  p_longitude double precision, p_accuracy_m double precision, p_observed_at timestamptz) returns timestamptz
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare l public.return_legs; s private.trip_tracking_sessions; previous private.trip_locations; received timestamptz; deadline timestamptz;
begin
  l := private.trip_leg(p_leg_id, true);
  received := clock_timestamp();
  if p_latitude is null or p_longitude is null or p_accuracy_m is null
    or not (p_latitude between -90 and 90 and p_longitude between -180 and 180 and p_accuracy_m between 0 and 10000) then
    raise exception 'invalid_tracking_position' using errcode = '22023';
  end if;
  if p_observed_at is null or p_observed_at < received - interval '60 seconds' or p_observed_at > received + interval '30 seconds' then
    raise exception 'invalid_tracking_time' using errcode = '22023';
  end if;
  select * into s from private.trip_tracking_sessions where leg_id = l.id;
  if not found or s.session_id is distinct from p_session_id or s.driver_id <> private.require_uid() or s.expires_at <= received then
    raise exception 'tracking_session_inactive' using errcode = '42501';
  end if;
  select * into previous from private.trip_locations where leg_id = l.id;
  if found then
    if received - previous.recorded_at < interval '5 seconds' then raise exception 'tracking_rate_limited' using errcode = '22023'; end if;
    if p_observed_at <= previous.observed_at then raise exception 'tracking_time_not_newer' using errcode = '22023'; end if;
  end if;
  deadline := received + interval '5 minutes';
  update private.trip_tracking_sessions set expires_at = deadline where leg_id = l.id;
  insert into private.trip_locations(leg_id, latitude, longitude, accuracy_m, observed_at, recorded_at, expires_at)
    values(l.id, p_latitude, p_longitude, p_accuracy_m, p_observed_at, received, deadline)
    on conflict(leg_id) do update set latitude = excluded.latitude, longitude = excluded.longitude, accuracy_m = excluded.accuracy_m,
      observed_at = excluded.observed_at, recorded_at = excluded.recorded_at, expires_at = excluded.expires_at;
  return deadline;
end $$;

-- A nonce protects old-tab cleanup; an explicit Stop without a nonce revokes any session for the leg.
create function public.stop_trip_tracking(p_leg_id uuid, p_session_id uuid default null) returns boolean
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare l public.return_legs;
begin
  l := private.trip_leg(p_leg_id, false);
  if p_session_id is not null and exists(select 1 from private.trip_tracking_sessions where leg_id = l.id and session_id <> p_session_id) then
    return false;
  end if;
  delete from private.trip_tracking_sessions where leg_id = l.id;
  return true;
end $$;
revoke all on function public.start_trip_tracking(uuid),
  public.publish_trip_location(uuid, uuid, double precision, double precision, double precision, timestamptz),
  public.stop_trip_tracking(uuid, uuid) from public;
grant execute on function public.start_trip_tracking(uuid),
  public.publish_trip_location(uuid, uuid, double precision, double precision, double precision, timestamptz),
  public.stop_trip_tracking(uuid, uuid) to authenticated;

-- Status the driver sees for their own leg: sharing state and last position (never other parties' data).
create function public.trip_tracking_for_leg(p_leg_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); l public.return_legs; t private.trip_locations; sharing boolean;
begin
  select * into l from public.return_legs where id = p_leg_id and owner_id = uid;
  if not found then raise exception 'leg_not_found' using errcode = '42501'; end if;
  select * into t from private.trip_locations where leg_id = l.id and expires_at > clock_timestamp();
  sharing := exists(select 1 from private.trip_tracking_sessions where leg_id = l.id and expires_at > clock_timestamp());
  return jsonb_build_object('active', private.leg_has_active_load(l.id), 'sharing', sharing,
    'position', case when t.leg_id is null then null else jsonb_build_object('latitude', t.latitude, 'longitude', t.longitude,
      'accuracy_m', t.accuracy_m, 'observed_at', t.observed_at, 'recorded_at', t.recorded_at, 'expires_at', t.expires_at) end);
end $$;
revoke all on function public.trip_tracking_for_leg(uuid) from public;
grant execute on function public.trip_tracking_for_leg(uuid) to authenticated;

-- A sender sees the van only while one of their own stops is the trip's next stop, so no sender can follow the van while it
-- visits other senders' addresses. (While their own stop is next, the van can still be near another stop it just left.)
create function private.trip_position_visible(p_request_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp
as $$
  select r.handshake_status = 'accepted_by_both' and r.sender_accepted and r.driver_accepted and r.matched_leg_id is not null
    and exists(select 1 from private.leg_next_stop(r.matched_leg_id) n where n.request_id = r.id)
  from public.delivery_requests r where r.id = p_request_id
$$;
revoke all on function private.trip_position_visible(uuid) from public;

-- Freshest unexpired position for a mutually accepted request: per-delivery sharing or the trip-level share.
create function private.visible_position(p_request_id uuid, p_as_driver boolean) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare r public.delivery_requests; result jsonb;
begin
  select * into r from public.delivery_requests where id = p_request_id;
  if not found or r.handshake_status <> 'accepted_by_both' or not r.sender_accepted or not r.driver_accepted then return null; end if;
  select to_jsonb(p) into result from (
    select x.source, x.latitude, x.longitude, x.accuracy_m, x.observed_at, x.recorded_at, x.expires_at from (
      select 'delivery'::text as source, d.latitude, d.longitude, d.accuracy_m, d.observed_at, d.recorded_at, d.expires_at
        from public.delivery_locations d where d.request_id = r.id
      union all
      select 'trip', t.latitude, t.longitude, t.accuracy_m, t.observed_at, t.recorded_at, t.expires_at
        from private.trip_locations t where t.leg_id = r.matched_leg_id and (p_as_driver or private.trip_position_visible(r.id))
    ) x where x.expires_at > clock_timestamp() order by x.observed_at desc limit 1
  ) p;
  return result;
end $$;
revoke all on function private.visible_position(uuid, boolean) from public;

-- Superset of delivery_tracking_for_request: also reports the trip-level position and handoff progress.
create function public.tracking_for_request(p_request_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, extensions, pg_temp
as $$
declare uid text := private.require_uid(); r public.delivery_requests; as_driver boolean; live boolean; pos jsonb;
begin
  select * into r from public.delivery_requests where id = p_request_id;
  if not found then raise exception 'unlocked_party_required' using errcode = '42501'; end if;
  as_driver := exists(select 1 from public.return_legs where id = r.matched_leg_id and owner_id = uid);
  if r.owner_id <> uid and not as_driver then raise exception 'unlocked_party_required' using errcode = '42501'; end if;
  live := r.handshake_status = 'accepted_by_both' and r.sender_accepted and r.driver_accepted;
  pos := case when live then private.visible_position(r.id, as_driver) end;
  return jsonb_build_object('active', live,
    'position', case when pos is null then null else pos || jsonb_build_object(
      'pickup_latitude', st_y(r.pickup::geometry), 'pickup_longitude', st_x(r.pickup::geometry),
      'dropoff_latitude', st_y(r.dropoff::geometry), 'dropoff_longitude', st_x(r.dropoff::geometry)) end,
    'pickup_recorded', r.handoff_pickup_key is not null, 'delivery_recorded', r.handoff_dropoff_key is not null);
end $$;
revoke all on function public.tracking_for_request(uuid) from public;
grant execute on function public.tracking_for_request(uuid) to authenticated;

-- Stop collecting when no mutually accepted load remains on the trip, or the trip closes.
create function private.clear_idle_trip_tracking() returns trigger
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare leg uuid;
begin
  foreach leg in array array[old.matched_leg_id, new.matched_leg_id] loop
    if leg is not null and not private.leg_has_active_load(leg) then
      delete from private.trip_tracking_sessions where leg_id = leg;
    end if;
  end loop;
  return new;
end $$;
revoke all on function private.clear_idle_trip_tracking() from public;
create trigger delivery_requests_clear_idle_trip_tracking
  after update of handshake_status, matched_leg_id, sender_accepted, driver_accepted on public.delivery_requests
  for each row execute function private.clear_idle_trip_tracking();

create function private.clear_closed_trip_tracking() returns trigger
  language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  delete from private.trip_tracking_sessions where leg_id = new.id;
  return new;
end $$;
revoke all on function private.clear_closed_trip_tracking() from public;
create trigger return_legs_clear_closed_trip_tracking after update of status on public.return_legs
  for each row when (new.status = 'closed') execute function private.clear_closed_trip_tracking();
