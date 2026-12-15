alter table public.delivery_requests drop constraint delivery_requests_handshake_status_check;
alter table public.delivery_requests add constraint delivery_requests_handshake_status_check
  check (handshake_status in ('pending','proposed','accepted_by_both','delivered','cancelled'));
alter table public.delivery_requests
  add column cancelled_leg_id uuid references public.return_legs(id),
  add column cancelled_at timestamptz,
  add column cancelled_by text,
  add column cancellation_reason text;
drop policy "requests_delete_own_unmatched" on public.delivery_requests;
create policy "requests_delete_own_unmatched" on public.delivery_requests for delete to authenticated
  using (owner_id = (select auth.uid()) and matched_leg_id is null and handshake_status = 'pending');

create function public.cancel_loop(p_request_id uuid, p_reason text) returns text
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); r public.delivery_requests; driver_id text;
begin
  if p_reason is null or char_length(btrim(p_reason)) not between 1 and 300 then
    raise exception 'cancellation_reason_required' using errcode = '22023';
  end if;
  perform private.lock_bookings();
  select * into r from public.delivery_requests where id = p_request_id for update;
  if not found then raise exception 'request_not_found' using errcode = '42501'; end if;
  select owner_id into driver_id from public.return_legs where id = coalesce(r.matched_leg_id, r.cancelled_leg_id);
  if uid <> r.owner_id and uid is distinct from driver_id then raise exception 'not_a_party' using errcode = '42501'; end if;
  if r.handshake_status = 'cancelled' then return 'cancelled'; end if;
  if r.handshake_status = 'delivered' or r.handoff_pickup_key is not null then
    raise exception 'cancellation_not_allowed' using errcode = '22023';
  end if;
  update public.delivery_requests set cancelled_leg_id = matched_leg_id, matched_leg_id = null,
    handshake_status = 'cancelled', cancelled_at = now(), cancelled_by = uid, cancellation_reason = btrim(p_reason)
  where id = p_request_id;
  return 'cancelled';
end
$$;
revoke all on function public.cancel_loop(uuid,text) from public;
grant execute on function public.cancel_loop(uuid,text) to authenticated;

create or replace function public.request_board()
  returns table (id uuid, zone_from text, zone_to text, payload_kg numeric, handshake_status text, mine boolean)
  language sql stable security definer set search_path = public, pg_temp
as $$
  select r.id,r.zone_from,r.zone_to,r.payload_kg,r.handshake_status,r.owner_id = (select private.require_uid())
  from public.delivery_requests r where r.handshake_status in ('pending','proposed','accepted_by_both')
  order by r.created_at desc limit 100
$$;

create or replace function public.find_matches_for_request(p_request_id uuid)
  returns table (leg_id uuid,cargo_distance double precision,pickup_detour_m int,dropoff_detour_m int,added_km numeric,
                courier_quote numeric,loop_price numeric,sender_saves numeric,score double precision)
  language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  if not exists (select 1 from public.delivery_requests where id = p_request_id and owner_id = private.require_uid() and handshake_status = 'pending') then
    raise exception 'request_not_found' using errcode = '42501';
  end if;
  return query select c.leg_id,c.cargo_distance,c.pickup_detour_m,c.dropoff_detour_m,c.added_km,
    c.courier_quote,c.loop_price,c.sender_saves,c.score
    from private.candidate_legs(p_request_id) c join public.return_legs l on l.id = c.leg_id and l.depart_at > now()
    order by c.score limit 10;
end
$$;

create table public.route_templates (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null default auth.uid() references public.producer_profiles(user_id),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  route geography(LineString,4326) not null,
  max_detour_meters int not null,
  capacity_kg numeric(7,1) not null,
  cargo_profile vector(8) not null,
  created_at timestamptz not null default now(),
  unique(owner_id,name)
);
alter table public.route_templates enable row level security;
create policy "templates_select_own" on public.route_templates for select to authenticated using ((select auth.uid()) = owner_id);
grant select on public.route_templates to authenticated;
create function public.save_route_template(p_leg_id uuid,p_name text) returns uuid
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); result uuid;
begin
  if p_name is null or char_length(btrim(p_name)) not between 1 and 80 then raise exception 'template_name_required' using errcode = '22023'; end if;
  insert into public.route_templates(owner_id,name,route,max_detour_meters,capacity_kg,cargo_profile)
    select uid,btrim(p_name),route,max_detour_meters,capacity_kg,cargo_profile from public.return_legs where id = p_leg_id and owner_id = uid
    returning id into result;
  if result is null then raise exception 'leg_not_found' using errcode = '42501'; end if;
  return result;
end
$$;
create function public.post_route_template(p_template_id uuid,p_depart_at timestamptz) returns uuid
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); result uuid;
begin
  if p_depart_at is null or p_depart_at <= clock_timestamp() then raise exception 'departure_must_be_future' using errcode = '22023'; end if;
  insert into public.return_legs(owner_id,route,max_detour_meters,capacity_kg,cargo_profile,depart_at)
    select uid,route,max_detour_meters,capacity_kg,cargo_profile,p_depart_at from public.route_templates where id = p_template_id and owner_id = uid
    returning id into result;
  if result is null then raise exception 'template_not_found' using errcode = '42501'; end if;
  return result;
end
$$;
revoke all on function public.save_route_template(uuid,text), public.post_route_template(uuid,timestamptz) from public;
grant execute on function public.save_route_template(uuid,text), public.post_route_template(uuid,timestamptz) to authenticated;

create table public.delivery_exceptions (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.delivery_requests(id),
  reporter_id text not null,
  category text not null check (category in ('delay','damage','other')),
  note text not null check (char_length(btrim(note)) between 1 and 500),
  resolution text,
  resolved_at timestamptz,
  resolved_by text,
  created_at timestamptz not null default now()
);
create index delivery_exceptions_request_idx on public.delivery_exceptions(request_id);
alter table public.delivery_exceptions enable row level security;
create policy "exceptions_visible_request" on public.delivery_exceptions for select to authenticated
  using (exists (select 1 from public.delivery_requests r where r.id = request_id));
grant select on public.delivery_exceptions to authenticated;
create function public.log_delivery_exception(p_request_id uuid,p_category text,p_note text) returns uuid
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); r public.delivery_requests; result uuid;
begin
  if p_category is null or p_category not in ('delay','damage','other') or p_note is null or char_length(btrim(p_note)) not between 1 and 500 then
    raise exception 'invalid_exception' using errcode = '22023';
  end if;
  select * into r from public.delivery_requests where id = p_request_id for share;
  if not found or r.handshake_status not in ('accepted_by_both','delivered') then raise exception 'handshake_incomplete' using errcode = '42501'; end if;
  if uid <> r.owner_id and not exists (select 1 from public.return_legs where id = r.matched_leg_id and owner_id = uid) then
    raise exception 'not_a_party' using errcode = '42501';
  end if;
  insert into public.delivery_exceptions(request_id,reporter_id,category,note) values(p_request_id,uid,p_category,btrim(p_note)) returning id into result;
  return result;
end
$$;
create function public.resolve_delivery_exception(p_exception_id uuid,p_resolution text) returns uuid
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); e public.delivery_exceptions;
begin
  if p_resolution is null or char_length(btrim(p_resolution)) not between 1 and 500 then raise exception 'resolution_required' using errcode = '22023'; end if;
  select * into e from public.delivery_exceptions where id = p_exception_id for update;
  if not found or not exists (select 1 from public.delivery_requests r where r.id = e.request_id and
    (r.owner_id = uid or exists (select 1 from public.return_legs l where l.id = r.matched_leg_id and l.owner_id = uid and r.handshake_status in ('accepted_by_both','delivered')))) then
    raise exception 'not_a_party' using errcode = '42501';
  end if;
  if e.resolved_at is not null then return e.id; end if;
  update public.delivery_exceptions set resolution = btrim(p_resolution),resolved_at = now(),resolved_by = uid where id = e.id;
  return e.id;
end
$$;
revoke all on function public.log_delivery_exception(uuid,text,text), public.resolve_delivery_exception(uuid,text) from public;
grant execute on function public.log_delivery_exception(uuid,text,text), public.resolve_delivery_exception(uuid,text) to authenticated;

create table public.validation_history (
  id bigint generated always as identity primary key,
  experiment_id uuid not null references public.validation_experiments(id),
  owner_id text not null,
  revision int not null,
  action text not null,
  snapshot jsonb not null,
  recorded_at timestamptz not null default now(),
  unique(experiment_id,revision)
);
alter table public.validation_history enable row level security;
create policy "history_select_own" on public.validation_history for select to authenticated using ((select auth.uid()) = owner_id);
grant select on public.validation_history to authenticated;
insert into public.validation_history(experiment_id,owner_id,revision,action,snapshot)
  select id,owner_id,1,'baseline',to_jsonb(e) - 'owner_id' from public.validation_experiments e;
create function private.capture_validation_history() returns trigger
  language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' and new is not distinct from old then return new; end if;
  insert into public.validation_history(experiment_id,owner_id,revision,action,snapshot)
    values(new.id,new.owner_id,coalesce((select max(revision) from public.validation_history where experiment_id = new.id),0)+1,
           lower(tg_op),to_jsonb(new) - 'owner_id');
  return new;
end
$$;
revoke all on function private.capture_validation_history() from public;
create trigger validation_history_capture after insert or update on public.validation_experiments
  for each row execute function private.capture_validation_history();
