-- pooled cargo delivery plans and verified handoffs
alter table public.return_legs
  add column capacity_m3 numeric(8,3) check (capacity_m3>0 and capacity_m3<=100),
  add column booking_locked boolean not null default false;
alter table public.delivery_requests
  add column volume_m3 numeric(8,3) check (volume_m3>0 and volume_m3<=100),
  add column required_compartment text not null default 'any' check (required_compartment in ('any','ambient','chilled')),
  add column require_verified_photos boolean not null default false,
  add column require_loading_check boolean not null default false,
  add column require_recipient_code boolean not null default false,
  add column dropoff_recorded_at timestamptz,
  add column recipient_confirmed_at timestamptz;
grant insert(capacity_m3) on public.return_legs to authenticated;
grant insert(volume_m3,required_compartment,require_verified_photos,require_loading_check,require_recipient_code) on public.delivery_requests to authenticated;
update public.return_legs l set booking_locked=true where exists(select 1 from public.delivery_requests r where r.matched_leg_id=l.id and r.handoff_pickup_key is not null);

create table public.cargo_compartments (
  id uuid primary key default gen_random_uuid(),
  leg_id uuid not null references public.return_legs(id),
  label text not null check (char_length(btrim(label)) between 1 and 80),
  kind text not null check (kind in ('ambient','chilled')),
  capacity_kg numeric(7,1) not null check (capacity_kg>0 and capacity_kg<=2000),
  capacity_m3 numeric(8,3) not null check (capacity_m3>0 and capacity_m3<=100),
  unique(leg_id,label)
);
alter table public.cargo_compartments enable row level security;
create policy "compartments_read_driver" on public.cargo_compartments for select to authenticated
  using (exists(select 1 from public.return_legs l where l.id=leg_id and l.owner_id=(select auth.uid())));
grant select on public.cargo_compartments to authenticated;
alter table public.delivery_requests add column matched_compartment_id uuid references public.cargo_compartments(id);
create index delivery_requests_compartment_idx on public.delivery_requests(matched_compartment_id);

create function public.add_cargo_compartment(p_leg_id uuid,p_label text,p_kind text,p_capacity_kg numeric,p_capacity_m3 numeric) returns uuid
  language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare uid text := private.require_uid(); l public.return_legs; result uuid;
begin
  perform private.lock_bookings();
  select * into l from public.return_legs where id=p_leg_id and owner_id=uid for update;
  if not found then raise exception 'leg_not_found' using errcode='42501'; end if;
  if l.booking_locked or exists(select 1 from public.delivery_requests where matched_leg_id=l.id and handshake_status not in ('delivered','cancelled')) then
    raise exception 'compartments_locked_after_booking' using errcode='22023';
  end if;
  if p_kind='chilled' and (l.cargo_profile::real[])[1]<0.85 then raise exception 'vehicle_not_chilled' using errcode='22023'; end if;
  if p_capacity_kg+(select coalesce(sum(capacity_kg),0) from public.cargo_compartments where leg_id=l.id)>l.capacity_kg
    or p_capacity_m3+(select coalesce(sum(capacity_m3),0) from public.cargo_compartments where leg_id=l.id)>l.capacity_m3 then
    raise exception 'compartments_exceed_vehicle_capacity' using errcode='22023';
  end if;
  insert into public.cargo_compartments(leg_id,label,kind,capacity_kg,capacity_m3)
    values(l.id,btrim(p_label),p_kind,p_capacity_kg,p_capacity_m3) returning id into result;
  return result;
end $$;
revoke all on function public.add_cargo_compartment(uuid,text,text,numeric,numeric) from public;
grant execute on function public.add_cargo_compartment(uuid,text,text,numeric,numeric) to authenticated;

create function private.compartment_for(p_leg_id uuid,p_request_id uuid)
  returns table(id uuid,label text,remaining_kg numeric,remaining_m3 numeric)
  language sql stable security definer set search_path = public, extensions, pg_temp
as $$
  select c.id,c.label,c.capacity_kg-u.kg,c.capacity_m3-u.m3
  from public.cargo_compartments c join public.delivery_requests r on r.id=p_request_id
  cross join lateral(select coalesce(sum(o.payload_kg),0) kg,coalesce(sum(o.volume_m3),0) m3
    from public.delivery_requests o where o.matched_leg_id=p_leg_id and o.matched_compartment_id=c.id
      and o.id<>r.id and o.handshake_status not in ('delivered','cancelled')) u
  where c.leg_id=p_leg_id and r.volume_m3 is not null
    and (r.required_compartment='any' or r.required_compartment=c.kind)
    and ((r.cargo_profile::real[])[1]<=0.5 or c.kind='chilled')
    and r.payload_kg<=c.capacity_kg-u.kg and r.volume_m3<=c.capacity_m3-u.m3
    and not exists(select 1 from public.delivery_requests o where o.matched_leg_id=p_leg_id and o.id<>r.id
      and o.handshake_status not in ('delivered','cancelled')
      and (o.matched_compartment_id=c.id or o.matched_compartment_id is null)
      and private.cargo_pair_conflict(o.cargo_profile,r.cargo_profile))
  order by c.capacity_m3-u.m3,c.id limit 1
$$;
revoke all on function private.compartment_for(uuid,uuid) from public;

-- Fixed route order, with travel to/from each off-route stop, handling and pickup waiting.
create function private.plan_leg(p_leg_id uuid,p_extra_request uuid default null,p_depart_at timestamptz default null)
  returns table(request_id uuid,stage text,eta timestamptz,done_at timestamptz,zone text,issue text)
  language plpgsql stable security definer set search_path = public, extensions, pg_temp
as $$
declare l public.return_legs; s record; cursor_at timestamptz; previous_position double precision := 0; metres double precision; speed double precision;
begin
  select * into l from public.return_legs where id=p_leg_id;
  if not found then raise exception 'leg_not_found' using errcode='22023'; end if;
  cursor_at := coalesce(p_depart_at,l.depart_at); metres := st_length(l.route); speed := l.average_speed_kph*1000/3600;
  for s in
    with jobs as (
      select r.* from public.delivery_requests r where r.matched_leg_id=l.id and r.handshake_status not in ('delivered','cancelled') and r.id is distinct from p_extra_request
      union all select r.* from public.delivery_requests r where r.id=p_extra_request
    )
    select r.id,r.handling_minutes,r.pickup_window_start,r.pickup_window_end,r.delivery_due_at,
      p.stage,p.zone,st_linelocatepoint(l.route::geometry,p.point::geometry) as position,st_distance(l.route,p.point) as detour
    from jobs r cross join lateral(values('pickup',r.pickup,r.zone_from,0),('delivery',r.dropoff,r.zone_to,1)) p(stage,point,zone,phase)
    order by position,p.phase desc,r.id
  loop
    cursor_at := cursor_at+make_interval(secs=>(greatest(0,s.position-previous_position)*metres+s.detour)/speed);
    request_id := s.id; stage := s.stage; zone := s.zone; eta := cursor_at;
    if stage='pickup' then eta := greatest(eta,coalesce(s.pickup_window_start,eta)); end if;
    done_at := eta+make_interval(mins=>s.handling_minutes);
    issue := case when stage='pickup' and eta>s.pickup_window_end then 'pickup_window'
                  when stage='delivery' and done_at>s.delivery_due_at then 'delivery_deadline' end;
    return next;
    cursor_at := done_at+make_interval(secs=>s.detour/speed); previous_position := s.position;
  end loop;
end $$;
revoke all on function private.plan_leg(uuid,uuid,timestamptz) from public;

alter function private.evaluate_legs(uuid) rename to evaluate_single_request_legs;
create function private.evaluate_legs(p_request_id uuid)
  returns table(leg_id uuid,cargo_distance double precision,pickup_detour_m int,dropoff_detour_m int,
    added_km numeric,delivery_km numeric,courier_quote numeric,marginal_cost numeric,loop_price numeric,
    sender_saves numeric,driver_earns numeric,score double precision,remaining_capacity_kg numeric,
    estimated_pickup_at timestamptz,estimated_delivery_at timestamptz,reasons text[])
  language sql stable security definer set search_path = public, extensions, pg_temp
as $$
  select e.leg_id,e.cargo_distance,e.pickup_detour_m,e.dropoff_detour_m,e.added_km,e.delivery_km,
    e.courier_quote,e.marginal_cost,e.loop_price,e.sender_saves,e.driver_earns,e.score,e.remaining_capacity_kg,
    plan.pickup_at,plan.delivery_at,
    array_remove(array_remove(case when bays.count>0 and bay.id is not null then array_remove(e.reasons,'pooled_cargo') else e.reasons end,'pickup_window'),'delivery_deadline') || array_remove(array[
      case when l.booking_locked then 'route_started' end,
      case when plan.other_conflict then 'pooled_schedule' end,
      case when plan.pickup_conflict then 'pickup_window' end,
      case when plan.delivery_conflict then 'delivery_deadline' end,
      case when (l.capacity_m3 is not null or bays.count>0) and r.volume_m3 is null then 'volume_unknown' end,
      case when r.volume_m3>l.capacity_m3-used.volume then 'volume_capacity' end,
      case when bays.count>0 and bay.id is null or bays.count=0 and r.required_compartment<>'any' then 'compartment' end,
      case when used.jobs>=20 then 'stop_limit' end
    ],null)
  from private.evaluate_single_request_legs(p_request_id) e
  join public.return_legs l on l.id=e.leg_id join public.delivery_requests r on r.id=p_request_id
  cross join lateral(select count(*) count from public.cargo_compartments where cargo_compartments.leg_id=l.id) bays
  cross join lateral(select coalesce(sum(o.volume_m3),0) volume,count(*) jobs from public.delivery_requests o
    where o.matched_leg_id=l.id and o.id<>r.id and o.handshake_status not in ('delivered','cancelled')) used
  left join lateral private.compartment_for(l.id,r.id) bay on true
  cross join lateral(select max(eta) filter(where request_id=r.id and stage='pickup') pickup_at,
    max(done_at) filter(where request_id=r.id and stage='delivery') delivery_at,
    coalesce(bool_or(issue is not null) filter(where request_id<>r.id),false) other_conflict,
    coalesce(bool_or(issue='pickup_window') filter(where request_id=r.id),false) pickup_conflict,
    coalesce(bool_or(issue='delivery_deadline') filter(where request_id=r.id),false) delivery_conflict
    from private.plan_leg(l.id,r.id)) plan
$$;
revoke all on function private.evaluate_legs(uuid) from public;

create function private.refresh_leg_estimates(p_leg_id uuid) returns void
  language sql security definer set search_path = public, pg_temp
as $$
  with estimates as(select request_id,max(eta) filter(where stage='pickup') pickup_at,
    max(done_at) filter(where stage='delivery') delivery_at from private.plan_leg(p_leg_id) group by request_id)
  update public.delivery_requests r set estimated_pickup_at=e.pickup_at,estimated_delivery_at=e.delivery_at from estimates e where r.id=e.request_id
$$;
revoke all on function private.refresh_leg_estimates(uuid) from public;
create or replace function private.reserve_loop(p_request_id uuid,p_leg_id uuid,p_owner_id text) returns numeric
  language plpgsql set search_path = public, pg_temp
as $$
declare r public.delivery_requests; l public.return_legs; c record; bay uuid;
begin
  perform private.lock_bookings();
  select * into r from public.delivery_requests where id=p_request_id for update;
  if not found or r.owner_id<>p_owner_id or r.matched_leg_id is not null or r.handshake_status<>'pending' then
    raise exception 'request_not_available' using errcode='42501';
  end if;
  select * into l from public.return_legs where id=p_leg_id for update;
  if not found or l.status<>'open' or l.depart_at<=clock_timestamp() then raise exception 'leg_not_compatible' using errcode='22023'; end if;
  select * into c from private.evaluate_legs(p_request_id) where leg_id=p_leg_id and cardinality(reasons)=0;
  if not found then raise exception 'leg_not_compatible' using errcode='22023'; end if;
  select id into bay from private.compartment_for(l.id,r.id);
  update public.delivery_requests set matched_leg_id=p_leg_id,matched_compartment_id=bay,handshake_status='proposed',sender_accepted=false,driver_accepted=false,
    courier_quote_usd=c.courier_quote,loop_price_usd=c.loop_price,marginal_cost_usd=c.marginal_cost,added_km=c.added_km,delivery_km=c.delivery_km where id=r.id;
  perform private.refresh_leg_estimates(l.id);
  return c.sender_saves;
end $$;
create function private.validate_departure() returns trigger
  language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if new.depart_at is distinct from old.depart_at and ((old.booking_locked and exists(select 1 from public.delivery_requests where matched_leg_id=old.id and handshake_status not in ('delivered','cancelled')))
    or exists(select 1 from private.plan_leg(old.id,null,new.depart_at) where issue is not null)) then
    raise exception 'pooled_schedule_conflict' using errcode='22023';
  end if;
  return new;
end $$;
revoke all on function private.validate_departure() from public;
create trigger validate_pooled_departure before update of depart_at on public.return_legs for each row execute function private.validate_departure();
create function private.refresh_after_cancellation() returns trigger
  language plpgsql security definer set search_path = public, pg_temp
as $$ begin perform private.refresh_leg_estimates(old.matched_leg_id); return new; end $$;
revoke all on function private.refresh_after_cancellation() from public;
create trigger refresh_cancelled_itinerary after update of matched_leg_id on public.delivery_requests
  for each row when(old.matched_leg_id is not null and new.matched_leg_id is null) execute function private.refresh_after_cancellation();

create function public.cargo_manifest(p_leg_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); result jsonb;
begin
  if not exists(select 1 from public.return_legs where id=p_leg_id and owner_id=uid) then raise exception 'leg_not_found' using errcode='42501'; end if;
  select jsonb_build_object('booking_locked',l.booking_locked,'capacity_kg',l.capacity_kg,'capacity_m3',l.capacity_m3,
    'compartments',coalesce((select jsonb_agg(to_jsonb(c)) from public.cargo_compartments c where c.leg_id=l.id),'[]'::jsonb),
    'stops',coalesce((select jsonb_agg(to_jsonb(s) order by eta,request_id,stage) from private.plan_leg(l.id) s),'[]'::jsonb),
    'loads',coalesce((select jsonb_agg(jsonb_build_object('request_id',r.id,'zone_from',r.zone_from,'zone_to',r.zone_to,
      'payload_kg',r.payload_kg,'volume_m3',r.volume_m3,'compartment_id',r.matched_compartment_id,'status',r.handshake_status))
      from public.delivery_requests r where r.matched_leg_id=l.id and r.handshake_status not in ('delivered','cancelled')),'[]'::jsonb)) into result
  from public.return_legs l where l.id=p_leg_id;
  return result;
end $$;
revoke all on function public.cargo_manifest(uuid) from public;
grant execute on function public.cargo_manifest(uuid) to authenticated;

create table public.delivery_templates (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null default auth.uid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  source_request_id uuid not null references public.delivery_requests(id),
  snapshot jsonb not null,
  created_at timestamptz not null default now(),
  unique(owner_id,name)
);
create index delivery_templates_owner_idx on public.delivery_templates(owner_id);
alter table public.delivery_templates enable row level security;
create policy "delivery_templates_read_own" on public.delivery_templates for select to authenticated using(owner_id=(select auth.uid()));
grant select on public.delivery_templates to authenticated;
alter table public.delivery_requests add column delivery_template_id uuid references public.delivery_templates(id),add column plan_post_key uuid;
create unique index delivery_requests_plan_key on public.delivery_requests(owner_id,plan_post_key) where plan_post_key is not null;
create function public.save_delivery_template(p_request_id uuid,p_name text) returns uuid
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); result uuid;
begin
  insert into public.delivery_templates(owner_id,name,source_request_id,snapshot)
    select uid,btrim(p_name),r.id,jsonb_build_object('pickup',r.pickup::text,'dropoff',r.dropoff::text,'payload_kg',r.payload_kg,
      'handling_note',r.handling_note,'cargo_profile',r.cargo_profile::text,'cooperative_id',r.cooperative_id,
      'volume_m3',r.volume_m3,'required_compartment',r.required_compartment,'handling_minutes',r.handling_minutes,
      'require_verified_photos',r.require_verified_photos,'require_loading_check',r.require_loading_check,'require_recipient_code',r.require_recipient_code)
    from public.delivery_requests r where r.id=p_request_id and r.owner_id=uid returning id into result;
  if result is null then raise exception 'request_not_found' using errcode='42501'; end if;
  return result;
end $$;
create function public.post_delivery_template(p_template_id uuid,p_pickup_start timestamptz,p_pickup_end timestamptz,p_due timestamptz,p_post_key uuid) returns uuid
  language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare uid text := private.require_uid(); saved public.delivery_templates; r public.delivery_requests; s jsonb; result uuid;
begin
  perform private.lock_bookings();
  select * into r from public.delivery_requests where owner_id=uid and plan_post_key=p_post_key;
  if found then
    if r.delivery_template_id is distinct from p_template_id or r.pickup_window_start is distinct from p_pickup_start
      or r.pickup_window_end is distinct from p_pickup_end or r.delivery_due_at is distinct from p_due then raise exception 'post_key_conflict' using errcode='22023'; end if;
    return r.id;
  end if;
  if p_post_key is null or p_pickup_start is null or p_pickup_end is null or p_due is null
    or p_pickup_start<=clock_timestamp() or p_pickup_start>p_pickup_end or p_pickup_end>p_due then
    raise exception 'future_window_required' using errcode='22023';
  end if;
  select * into saved from public.delivery_templates where id=p_template_id and owner_id=uid;
  if not found then raise exception 'template_not_found' using errcode='42501'; end if;
  s := saved.snapshot;
  insert into public.delivery_requests(owner_id,pickup,dropoff,payload_kg,handling_note,cargo_profile,cooperative_id,volume_m3,required_compartment,
    handling_minutes,require_verified_photos,require_loading_check,require_recipient_code,pickup_window_start,pickup_window_end,delivery_due_at,delivery_template_id,plan_post_key)
    values(uid,(s->>'pickup')::geography,(s->>'dropoff')::geography,(s->>'payload_kg')::numeric,s->>'handling_note',(s->>'cargo_profile')::vector,
      (s->>'cooperative_id')::uuid,(s->>'volume_m3')::numeric,s->>'required_compartment',(s->>'handling_minutes')::int,
      (s->>'require_verified_photos')::boolean,(s->>'require_loading_check')::boolean,(s->>'require_recipient_code')::boolean,
      p_pickup_start,p_pickup_end,p_due,saved.id,p_post_key) returning id into result;
  return result;
end $$;
revoke all on function public.save_delivery_template(uuid,text),public.post_delivery_template(uuid,timestamptz,timestamptz,timestamptz,uuid) from public;
grant execute on function public.save_delivery_template(uuid,text),public.post_delivery_template(uuid,timestamptz,timestamptz,timestamptz,uuid) to authenticated;

alter table public.route_templates add column capacity_m3 numeric(8,3),add column compartment_snapshot jsonb not null default '[]'::jsonb;
create or replace function public.save_route_template(p_leg_id uuid,p_name text) returns uuid
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); result uuid;
begin
  insert into public.route_templates(owner_id,name,route,max_detour_meters,capacity_kg,cargo_profile,average_speed_kph,cooperative_id,capacity_m3,compartment_snapshot)
    select uid,btrim(p_name),l.route,l.max_detour_meters,l.capacity_kg,l.cargo_profile,l.average_speed_kph,l.cooperative_id,l.capacity_m3,
      coalesce((select jsonb_agg(jsonb_build_object('label',c.label,'kind',c.kind,'capacity_kg',c.capacity_kg,'capacity_m3',c.capacity_m3))
        from public.cargo_compartments c where c.leg_id=l.id),'[]'::jsonb)
    from public.return_legs l where l.id=p_leg_id and l.owner_id=uid returning id into result;
  if result is null then raise exception 'leg_not_found' using errcode='42501'; end if;
  return result;
end $$;
create or replace function public.post_route_template(p_template_id uuid,p_depart_at timestamptz) returns uuid
  language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare uid text := private.require_uid(); t public.route_templates; result uuid; c jsonb;
begin
  perform private.lock_bookings();
  if p_depart_at is null or p_depart_at<=clock_timestamp() then raise exception 'departure_must_be_future' using errcode='22023'; end if;
  select * into t from public.route_templates where id=p_template_id and owner_id=uid;
  if not found then raise exception 'template_not_found' using errcode='42501'; end if;
  insert into public.return_legs(owner_id,route,max_detour_meters,capacity_kg,cargo_profile,average_speed_kph,cooperative_id,capacity_m3,depart_at)
    values(uid,t.route,t.max_detour_meters,t.capacity_kg,t.cargo_profile,t.average_speed_kph,t.cooperative_id,t.capacity_m3,p_depart_at) returning id into result;
  for c in select value from jsonb_array_elements(t.compartment_snapshot) loop
    perform public.add_cargo_compartment(result,c->>'label',c->>'kind',(c->>'capacity_kg')::numeric,(c->>'capacity_m3')::numeric);
  end loop;
  return result;
end $$;

create table private.verified_photos (
  request_id uuid not null references public.delivery_requests(id),stage text not null check(stage in ('pickup','delivery')),
  photo_key text not null,actor_id text not null,size_bytes bigint not null check(size_bytes between 1 and 10485760),
  content_type text not null check(content_type in ('image/jpeg','image/png','image/webp')),
  etag text not null check(char_length(etag)>0),verified_at timestamptz not null default now(),
  primary key(request_id,stage,photo_key)
);
create table private.recipient_challenges (
  request_id uuid primary key references public.delivery_requests(id),
  code_hash text not null,attempts int not null default 0,issued_at timestamptz not null default now(),confirmed_at timestamptz
);
alter table private.verified_photos enable row level security;
alter table private.recipient_challenges enable row level security;
create table public.loading_checks (
  request_id uuid primary key references public.delivery_requests(id),driver_id text not null,
  checked_at timestamptz not null default now()
);
alter table public.loading_checks enable row level security;
create policy "loading_checks_read_parties" on public.loading_checks for select to authenticated
  using(exists(select 1 from public.delivery_requests r where r.id=request_id));
grant select on public.loading_checks to authenticated;

create function public.record_loading_check(p_request_id uuid,p_vehicle_checked boolean,p_secured boolean,p_separation_checked boolean) returns void
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); r public.delivery_requests;
begin
  perform private.lock_bookings();
  select * into r from public.delivery_requests where id=p_request_id for update;
  if not found or r.handshake_status<>'accepted_by_both' or not exists(select 1 from public.return_legs where id=r.matched_leg_id and owner_id=uid) then
    raise exception 'accepted_driver_required' using errcode='42501';
  end if;
  if p_vehicle_checked is not true or p_secured is not true or p_separation_checked is not true then raise exception 'complete_loading_check_required' using errcode='22023'; end if;
  if exists(select 1 from public.delivery_requests where matched_leg_id=r.matched_leg_id and handshake_status='proposed') then
    raise exception 'pending_proposals_remain' using errcode='22023';
  end if;
  insert into public.loading_checks(request_id,driver_id) values(r.id,uid) on conflict(request_id) do nothing;
end $$;
create function public.handoff_context(p_request_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); r public.delivery_requests;
begin
  select * into r from public.delivery_requests where id=p_request_id;
  if not found or r.handshake_status not in ('accepted_by_both','delivered') or (r.owner_id<>uid
    and not exists(select 1 from public.return_legs where id=r.matched_leg_id and owner_id=uid)) then raise exception 'unlocked_party_required' using errcode='42501'; end if;
  return jsonb_build_object('actor_id',uid);
end $$;
create function public.attest_handoff(p_request_id uuid,p_stage text,p_key text,p_actor_id text,p_size_bytes bigint,p_content_type text,p_etag text) returns void
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.delivery_requests;
begin
  perform private.lock_bookings();
  select * into r from public.delivery_requests where id=p_request_id for update;
  if not found or r.handshake_status not in ('accepted_by_both','delivered') or (r.owner_id is distinct from p_actor_id and
    not exists(select 1 from public.return_legs where id=r.matched_leg_id and owner_id=p_actor_id)) then raise exception 'unlocked_party_required' using errcode='42501'; end if;
  if p_stage is null or p_stage not in ('pickup','delivery') or p_key is null or p_key !~ ('^handoffs/'||r.id::text||'/'||p_stage||'-[A-Za-z0-9._-]{1,80}$') then
    raise exception 'bad_photo_key' using errcode='22023';
  end if;
  if (case when p_stage='pickup' then r.handoff_pickup_key else r.handoff_dropoff_key end)=p_key
    and exists(select 1 from private.verified_photos where request_id=r.id and stage=p_stage and photo_key=p_key and etag<>p_etag) then
    raise exception 'photo_changed_after_recording' using errcode='22023';
  end if;
  insert into private.verified_photos(request_id,stage,photo_key,actor_id,size_bytes,content_type,etag)
    values(r.id,p_stage,p_key,p_actor_id,p_size_bytes,p_content_type,p_etag)
    on conflict(request_id,stage,photo_key) do update set actor_id=excluded.actor_id,size_bytes=excluded.size_bytes,
      content_type=excluded.content_type,etag=excluded.etag,verified_at=now()
    where (case when p_stage='pickup' then r.handoff_pickup_key else r.handoff_dropoff_key end) is null;
end $$;
revoke all on function public.attest_handoff(uuid,text,text,text,bigint,text,text) from public;
grant execute on function public.attest_handoff(uuid,text,text,text,bigint,text,text) to service_role;

create function private.complete_delivery(p_request_id uuid) returns void
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.delivery_requests; driver text;
begin
  select * into r from public.delivery_requests where id=p_request_id for update;
  if r.handshake_status='delivered' then return; end if;
  select owner_id into driver from public.return_legs where id=r.matched_leg_id;
  update public.delivery_requests set handshake_status='delivered',delivered_at=now() where id=r.id;
  insert into public.savings_ledger(business_id,request_id,role,amount_usd,empty_km_cut,co2_kg) values
    (r.owner_id,r.id,'sender',r.courier_quote_usd-r.loop_price_usd,0,greatest(0,round(((r.delivery_km-r.added_km)*0.26)::numeric,2))),
    (driver,r.id,'driver',r.loop_price_usd-r.marginal_cost_usd,r.delivery_km,0) on conflict do nothing;
end $$;
revoke all on function private.complete_delivery(uuid) from public;
create or replace function public.record_handoff(p_request_id uuid,p_stage text,p_photo_key text) returns text
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); r public.delivery_requests; existing_key text;
begin
  if p_stage is null or p_stage not in ('pickup','delivery') then raise exception 'bad_stage' using errcode='22023'; end if;
  if p_photo_key is null or p_photo_key !~ ('^handoffs/'||p_request_id::text||'/'||p_stage||'-[A-Za-z0-9._-]{1,80}$') then raise exception 'bad_photo_key' using errcode='22023'; end if;
  perform private.lock_bookings();
  select * into r from public.delivery_requests where id=p_request_id for update;
  if not found or r.handshake_status not in ('accepted_by_both','delivered') then raise exception 'handshake_incomplete' using errcode='42501'; end if;
  if uid<>r.owner_id and not exists(select 1 from public.return_legs where id=r.matched_leg_id and owner_id=uid) then raise exception 'not_a_party' using errcode='42501'; end if;
  existing_key := case when p_stage='pickup' then r.handoff_pickup_key else r.handoff_dropoff_key end;
  if existing_key is not null then
    if existing_key=p_photo_key then return r.handshake_status; end if;
    raise exception 'handoff_already_recorded' using errcode='22023';
  end if;
  if r.handshake_status='delivered' then raise exception 'handshake_incomplete' using errcode='42501'; end if;
  if (r.require_verified_photos or r.require_recipient_code) and not exists(select 1 from private.verified_photos where request_id=r.id and stage=p_stage and photo_key=p_photo_key) then
    raise exception 'photo_not_verified' using errcode='22023';
  end if;
  if p_stage='pickup' then
    if r.require_loading_check and not exists(select 1 from public.loading_checks where request_id=r.id) then raise exception 'loading_check_required' using errcode='22023'; end if;
    update public.delivery_requests set handoff_pickup_key=p_photo_key where id=r.id;
    update public.return_legs set booking_locked=true where id=r.matched_leg_id;
    return 'accepted_by_both';
  end if;
  if r.handoff_pickup_key is null then raise exception 'pickup_photo_missing' using errcode='22023'; end if;
  update public.delivery_requests set handoff_dropoff_key=p_photo_key,dropoff_recorded_at=now() where id=r.id;
  if r.require_recipient_code then return 'accepted_by_both'; end if;
  perform private.complete_delivery(r.id);
  return 'delivered';
end $$;

create function public.issue_recipient_code(p_request_id uuid) returns text
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); r public.delivery_requests; code text := substring(replace(gen_random_uuid()::text,'-',''),1,12);
begin
  perform private.lock_bookings();
  select * into r from public.delivery_requests where id=p_request_id and owner_id=uid for update;
  if not found or not r.require_recipient_code or r.handshake_status in ('delivered','cancelled') then raise exception 'sender_code_request_required' using errcode='42501'; end if;
  insert into private.recipient_challenges(request_id,code_hash) values(r.id,encode(sha256(convert_to(code,'UTF8')),'hex'))
    on conflict(request_id) do update set code_hash=excluded.code_hash,attempts=0,issued_at=now(),confirmed_at=null;
  return code;
end $$;
create function public.confirm_recipient_code(p_request_id uuid,p_code text) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); r public.delivery_requests; challenge private.recipient_challenges;
begin
  perform private.lock_bookings();
  select * into r from public.delivery_requests where id=p_request_id for update;
  if not found or not r.require_recipient_code or not exists(select 1 from public.return_legs where id=r.matched_leg_id and owner_id=uid) then
    raise exception 'matched_driver_required' using errcode='42501';
  end if;
  if r.handshake_status='delivered' then return jsonb_build_object('ok',true,'status','delivered'); end if;
  if r.handshake_status<>'accepted_by_both' or r.handoff_dropoff_key is null then raise exception 'delivery_evidence_required' using errcode='22023'; end if;
  select * into challenge from private.recipient_challenges where request_id=r.id for update;
  if not found then return jsonb_build_object('ok',false,'error','recipient_code_not_issued'); end if;
  if challenge.attempts>=5 then return jsonb_build_object('ok',false,'error','recipient_code_locked','attempts_left',0); end if;
  if p_code is null or lower(btrim(p_code)) !~ '^[0-9a-f]{12}$' or encode(sha256(convert_to(lower(btrim(p_code)),'UTF8')),'hex')<>challenge.code_hash then
    update private.recipient_challenges set attempts=attempts+1 where request_id=r.id;
    return jsonb_build_object('ok',false,'error',case when challenge.attempts=4 then 'recipient_code_locked' else 'invalid_recipient_code' end,'attempts_left',4-challenge.attempts);
  end if;
  update private.recipient_challenges set confirmed_at=now() where request_id=r.id;
  update public.delivery_requests set recipient_confirmed_at=now() where id=r.id;
  perform private.complete_delivery(r.id);
  return jsonb_build_object('ok',true,'status','delivered');
end $$;
revoke all on function public.record_loading_check(uuid,boolean,boolean,boolean),public.handoff_context(uuid),
  public.issue_recipient_code(uuid),public.confirm_recipient_code(uuid,text) from public;
grant execute on function public.record_loading_check(uuid,boolean,boolean,boolean),public.handoff_context(uuid),
  public.issue_recipient_code(uuid),public.confirm_recipient_code(uuid,text) to authenticated;
