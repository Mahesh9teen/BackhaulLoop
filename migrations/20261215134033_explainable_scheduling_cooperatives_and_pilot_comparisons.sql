-- explainable scheduling cooperatives and pilot comparisons

create table public.cooperatives (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null default auth.uid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  created_at timestamptz not null default now()
);
create index cooperatives_owner_idx on public.cooperatives(owner_id);
create table public.cooperative_members (
  cooperative_id uuid not null references public.cooperatives(id),
  user_id text not null,
  joined_at timestamptz not null default now(),
  primary key(cooperative_id,user_id)
);
create index cooperative_members_user_idx on public.cooperative_members(user_id);
create table public.cooperative_invites (
  token_hash text primary key,
  cooperative_id uuid not null references public.cooperatives(id),
  expires_at timestamptz not null default now()+interval '7 days',
  used_at timestamptz
);
alter table public.cooperatives enable row level security;
alter table public.cooperative_members enable row level security;
alter table public.cooperative_invites enable row level security;

create function private.cooperative_member(p_id uuid,p_uid text) returns boolean
  language sql stable security definer set search_path = public, pg_temp
as $$ select exists(select 1 from public.cooperative_members where cooperative_id=p_id and user_id=p_uid) $$;
revoke all on function private.cooperative_member(uuid,text) from public;
create function private.my_cooperative(p_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp
as $$ select private.cooperative_member(p_id,auth.uid()) $$;
revoke all on function private.my_cooperative(uuid) from public;
grant usage on schema private to authenticated;
grant execute on function private.my_cooperative(uuid) to authenticated;
create policy "cooperatives_read_members" on public.cooperatives for select to authenticated
  using (private.my_cooperative(id));
create policy "cooperative_members_read_members" on public.cooperative_members for select to authenticated
  using (private.my_cooperative(cooperative_id));
grant select on public.cooperatives,public.cooperative_members to authenticated;
-- Invitation hashes are not exposed, including to members or the network owner.

create function public.create_cooperative(p_name text) returns uuid
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); result uuid;
begin
  if p_name is null or char_length(btrim(p_name)) not between 1 and 80 then raise exception 'cooperative_name_required' using errcode='22023'; end if;
  insert into public.cooperatives(owner_id,name) values(uid,btrim(p_name)) returning id into result;
  insert into public.cooperative_members values(result,uid,now());
  return result;
end $$;
create function public.create_cooperative_invite(p_cooperative_id uuid) returns text
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); token text := gen_random_uuid()::text || gen_random_uuid()::text;
begin
  perform private.lock_bookings();
  if not exists(select 1 from public.cooperatives where id=p_cooperative_id and owner_id=uid) then
    raise exception 'cooperative_owner_required' using errcode='42501';
  end if;
  insert into public.cooperative_invites(token_hash,cooperative_id) values(encode(sha256(convert_to(token,'UTF8')),'hex'),p_cooperative_id);
  return token;
end $$;
create function public.join_cooperative(p_token text) returns uuid
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); invite public.cooperative_invites;
begin
  if p_token is null or char_length(p_token)<>72 then raise exception 'invalid_invitation' using errcode='22023'; end if;
  perform private.lock_bookings();
  select * into invite from public.cooperative_invites where token_hash=encode(sha256(convert_to(p_token,'UTF8')),'hex') for update;
  if not found or invite.used_at is not null or invite.expires_at<=clock_timestamp() then raise exception 'invalid_invitation' using errcode='22023'; end if;
  if private.cooperative_member(invite.cooperative_id,uid) then raise exception 'already_a_member' using errcode='22023'; end if;
  insert into public.cooperative_members(cooperative_id,user_id) values(invite.cooperative_id,uid);
  update public.cooperative_invites set used_at=now() where token_hash=invite.token_hash;
  return invite.cooperative_id;
end $$;
create function public.remove_cooperative_member(p_cooperative_id uuid,p_user_id text) returns void
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); owner text;
begin
  perform private.lock_bookings();
  select owner_id into owner from public.cooperatives where id=p_cooperative_id;
  if not found or (uid<>owner and uid is distinct from p_user_id) or not private.cooperative_member(p_cooperative_id,uid) then
    raise exception 'cooperative_owner_required' using errcode='42501';
  end if;
  if p_user_id=owner then raise exception 'owner_cannot_leave' using errcode='22023'; end if;
  delete from public.cooperative_members where cooperative_id=p_cooperative_id and user_id=p_user_id;
  if not found then raise exception 'member_not_found' using errcode='22023'; end if;
end $$;
revoke all on function public.create_cooperative(text),public.create_cooperative_invite(uuid),
  public.join_cooperative(text),public.remove_cooperative_member(uuid,text) from public;
grant execute on function public.create_cooperative(text),public.create_cooperative_invite(uuid),
  public.join_cooperative(text),public.remove_cooperative_member(uuid,text) to authenticated;

alter table public.return_legs
  add column cooperative_id uuid references public.cooperatives(id),
  add column average_speed_kph numeric(5,2) not null default 30 check (average_speed_kph between 5 and 100);
alter table public.delivery_requests
  add column cooperative_id uuid references public.cooperatives(id),
  add column pickup_window_start timestamptz,
  add column pickup_window_end timestamptz,
  add column handling_minutes int not null default 10 check (handling_minutes between 0 and 120),
  add column estimated_pickup_at timestamptz,
  add column estimated_delivery_at timestamptz,
  add constraint valid_pickup_window check (
    (pickup_window_start is null and pickup_window_end is null)
    or (pickup_window_start is not null and pickup_window_end is not null and pickup_window_start<=pickup_window_end
        and (delivery_due_at is null or pickup_window_end<=delivery_due_at))
  );
create index return_legs_cooperative_idx on public.return_legs(cooperative_id);
create index delivery_requests_cooperative_idx on public.delivery_requests(cooperative_id);
grant insert(cooperative_id,average_speed_kph) on public.return_legs to authenticated;
grant insert(cooperative_id,pickup_window_start,pickup_window_end,handling_minutes) on public.delivery_requests to authenticated;
create function private.check_post_cooperative() returns trigger
  language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if new.cooperative_id is not null and not private.cooperative_member(new.cooperative_id,new.owner_id) then
    raise exception 'cooperative_membership_required' using errcode='42501';
  end if;
  return new;
end $$;
revoke all on function private.check_post_cooperative() from public;
create trigger legs_check_cooperative before insert or update of cooperative_id on public.return_legs
  for each row execute function private.check_post_cooperative();
create trigger requests_check_cooperative before insert or update of cooperative_id on public.delivery_requests
  for each row execute function private.check_post_cooperative();

-- One evaluator powers diagnostics and both reservation paths; rejected legs never expose routes/identities.
create function private.evaluate_legs(p_request_id uuid)
  returns table(leg_id uuid,cargo_distance double precision,pickup_detour_m int,dropoff_detour_m int,
    added_km numeric,delivery_km numeric,courier_quote numeric,marginal_cost numeric,loop_price numeric,
    sender_saves numeric,driver_earns numeric,score double precision,remaining_capacity_kg numeric,
    estimated_pickup_at timestamptz,estimated_delivery_at timestamptz,reasons text[])
  language sql stable security definer set search_path = public, extensions, pg_temp
as $$
  with geometry_checks as (
    select l.*,r.payload_kg,r.cargo_profile as requested_cargo,r.pickup_window_start,r.pickup_window_end,r.delivery_due_at,r.handling_minutes,
      st_distance(l.route,r.pickup) as pickup_distance,st_distance(l.route,r.dropoff) as dropoff_distance,
      st_linelocatepoint(l.route::geometry,r.pickup::geometry) as pickup_position,
      st_linelocatepoint(l.route::geometry,r.dropoff::geometry) as dropoff_position,
      st_length(l.route) as route_meters,
      round((st_distance(r.pickup,r.dropoff)/1000)::numeric,2) as delivery_km,
      l.capacity_kg-coalesce((select sum(o.payload_kg) from public.delivery_requests o
        where o.matched_leg_id=l.id and o.handshake_status not in ('delivered','cancelled') and o.id<>r.id),0) as remaining_capacity,
      exists(select 1 from public.delivery_requests o where o.matched_leg_id=l.id and o.handshake_status not in ('delivered','cancelled')
        and o.id<>r.id and private.cargo_pair_conflict(o.cargo_profile,r.cargo_profile)) as pooled_conflict
    from public.delivery_requests r join public.return_legs l on l.status='open' and l.owner_id<>r.owner_id
    where r.id=p_request_id and l.cooperative_id is not distinct from r.cooperative_id
      and (r.cooperative_id is null or (private.cooperative_member(r.cooperative_id,r.owner_id) and private.cooperative_member(r.cooperative_id,l.owner_id)))
  ), distances as (
    select g.*,round((2*(pickup_distance+dropoff_distance)/1000)::numeric,2) as added_km,
      depart_at+make_interval(secs=>(pickup_position*route_meters+pickup_distance)/(average_speed_kph*1000/3600)) as arrival_at
    from geometry_checks g
  ), timing as (
    select d.*,greatest(arrival_at,coalesce(pickup_window_start,arrival_at)) as pickup_at from distances d
  ), evaluated as (
    select t.*,pickup_at+make_interval(mins=>2*handling_minutes,
      secs=>(greatest(0,dropoff_position-pickup_position)*route_meters+pickup_distance+dropoff_distance)/(average_speed_kph*1000/3600)) as delivery_at,
      p.courier_quote,p.marginal_cost,p.loop_price,p.sender_saves,p.driver_earns
    from timing t left join lateral private.price_split(delivery_km,added_km) p on true
  )
  select id,(cargo_profile<->requested_cargo)::double precision,round(pickup_distance)::int,round(dropoff_distance)::int,
    added_km,delivery_km,courier_quote,marginal_cost,loop_price,sender_saves,driver_earns,
    (cargo_profile<->requested_cargo)::double precision+0.3*added_km::double precision,remaining_capacity,pickup_at,delivery_at,
    array_remove(array[
      case when depart_at<=now() then 'expired_departure' end,
      case when pickup_distance>max_detour_meters then 'pickup_detour' end,
      case when dropoff_distance>max_detour_meters then 'dropoff_detour' end,
      case when dropoff_position-pickup_position<0.02 then 'backtracking' end,
      case when payload_kg>remaining_capacity then 'capacity' end,
      case when not private.cargo_check(cargo_profile,requested_cargo) then 'vehicle_cargo' end,
      case when pooled_conflict then 'pooled_cargo' end,
      case when loop_price is null then 'economics' end,
      case when pickup_at>pickup_window_end then 'pickup_window' end,
      case when delivery_at>delivery_due_at then 'delivery_deadline' end
    ],null)
  from evaluated
$$;
revoke all on function private.evaluate_legs(uuid) from public;
create or replace function private.candidate_legs(p_request_id uuid)
  returns table(leg_id uuid,cargo_distance double precision,pickup_detour_m int,dropoff_detour_m int,
    added_km numeric,delivery_km numeric,courier_quote numeric,marginal_cost numeric,loop_price numeric,
    sender_saves numeric,driver_earns numeric,score double precision)
  language sql stable security definer set search_path = public, extensions, pg_temp
as $$
  select leg_id,cargo_distance,pickup_detour_m,dropoff_detour_m,added_km,delivery_km,courier_quote,marginal_cost,
    loop_price,sender_saves,driver_earns,score from private.evaluate_legs(p_request_id) where cardinality(reasons)=0
$$;
revoke all on function private.candidate_legs(uuid) from public;
create function public.match_diagnostics_for_request(p_request_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); r public.delivery_requests; result jsonb;
begin
  select * into r from public.delivery_requests where id=p_request_id and owner_id=uid and handshake_status='pending';
  if not found then raise exception 'request_not_found' using errcode='42501'; end if;
  if r.cooperative_id is not null and not private.cooperative_member(r.cooperative_id,uid) then
    raise exception 'cooperative_membership_required' using errcode='42501';
  end if;
  with e as materialized(select * from private.evaluate_legs(p_request_id)),
  safe as (select leg_id,cargo_distance,pickup_detour_m,dropoff_detour_m,added_km,courier_quote,loop_price,sender_saves,
    score,remaining_capacity_kg,estimated_pickup_at,estimated_delivery_at from e where cardinality(reasons)=0 order by score,leg_id limit 10),
  rejected as (select reason,count(*) as count from e cross join lateral unnest(reasons) reason group by reason)
  select jsonb_build_object('checked',(select count(*) from e),'matches',coalesce((select jsonb_agg(to_jsonb(safe) order by score,leg_id) from safe),'[]'::jsonb),
    'rejections',coalesce((select jsonb_agg(to_jsonb(rejected) order by reason) from rejected),'[]'::jsonb)) into result;
  return result;
end $$;
revoke all on function public.match_diagnostics_for_request(uuid) from public;
grant execute on function public.match_diagnostics_for_request(uuid) to authenticated;

create or replace function private.reserve_loop(p_request_id uuid,p_leg_id uuid,p_owner_id text) returns numeric
  language plpgsql set search_path = public, pg_temp
as $$
declare r public.delivery_requests; l public.return_legs; c record;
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
  update public.delivery_requests set matched_leg_id=p_leg_id,handshake_status='proposed',sender_accepted=false,driver_accepted=false,
    courier_quote_usd=c.courier_quote,loop_price_usd=c.loop_price,marginal_cost_usd=c.marginal_cost,added_km=c.added_km,delivery_km=c.delivery_km,
    estimated_pickup_at=c.estimated_pickup_at,estimated_delivery_at=c.estimated_delivery_at where id=p_request_id;
  return c.sender_saves;
end $$;
create or replace function public.accept_loop(p_request_id uuid) returns text
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); r public.delivery_requests; l public.return_legs; c record;
begin
  perform private.lock_bookings();
  select * into r from public.delivery_requests where id=p_request_id for update;
  if not found or r.matched_leg_id is null or r.handshake_status not in ('proposed','accepted_by_both') then
    raise exception 'nothing_to_accept' using errcode='22023';
  end if;
  select * into l from public.return_legs where id=r.matched_leg_id for update;
  if uid<>r.owner_id and uid<>l.owner_id then raise exception 'not_a_party' using errcode='42501'; end if;
  if r.handshake_status='accepted_by_both' then return r.handshake_status; end if;
  select * into c from private.evaluate_legs(r.id) where leg_id=l.id and cardinality(reasons)=0;
  if not found or l.depart_at<=clock_timestamp() then raise exception 'leg_not_compatible' using errcode='22023'; end if;
  update public.delivery_requests set sender_accepted=sender_accepted or uid=r.owner_id,
    driver_accepted=driver_accepted or uid=l.owner_id,estimated_pickup_at=c.estimated_pickup_at,estimated_delivery_at=c.estimated_delivery_at where id=r.id;
  update public.delivery_requests set handshake_status=case when sender_accepted and driver_accepted then 'accepted_by_both' else 'proposed' end
    where id=r.id returning handshake_status into r.handshake_status;
  return r.handshake_status;
end $$;
create or replace function public.request_board()
  returns table(id uuid,zone_from text,zone_to text,payload_kg numeric,handshake_status text,mine boolean)
  language sql stable security definer set search_path = public, pg_temp
as $$
  select r.id,r.zone_from,r.zone_to,r.payload_kg,r.handshake_status,r.owner_id=(select private.require_uid())
    from public.delivery_requests r where r.handshake_status in ('pending','proposed','accepted_by_both')
    and (r.cooperative_id is null or private.my_cooperative(r.cooperative_id))
    order by r.created_at desc limit 100
$$;

-- Template reuse explicitly chooses a network; it never silently publishes a private template.
alter table public.route_templates
  add column cooperative_id uuid references public.cooperatives(id),
  add column average_speed_kph numeric(5,2) not null default 30;
create or replace function public.save_route_template(p_leg_id uuid,p_name text) returns uuid
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); result uuid;
begin
  if p_name is null or char_length(btrim(p_name)) not between 1 and 80 then raise exception 'template_name_required' using errcode='22023'; end if;
  insert into public.route_templates(owner_id,name,route,max_detour_meters,capacity_kg,cargo_profile,cooperative_id,average_speed_kph)
    select uid,btrim(p_name),route,max_detour_meters,capacity_kg,cargo_profile,cooperative_id,average_speed_kph
    from public.return_legs where id=p_leg_id and owner_id=uid returning id into result;
  if result is null then raise exception 'leg_not_found' using errcode='42501'; end if;
  return result;
end $$;
create or replace function public.post_route_template(p_template_id uuid,p_depart_at timestamptz) returns uuid
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); result uuid;
begin
  if p_depart_at is null or p_depart_at<=clock_timestamp() then raise exception 'departure_must_be_future' using errcode='22023'; end if;
  insert into public.return_legs(owner_id,route,max_detour_meters,capacity_kg,cargo_profile,depart_at,cooperative_id,average_speed_kph)
    select uid,route,max_detour_meters,capacity_kg,cargo_profile,p_depart_at,cooperative_id,average_speed_kph
    from public.route_templates where id=p_template_id and owner_id=uid returning id into result;
  if result is null then raise exception 'template_not_found' using errcode='42501'; end if;
  return result;
end $$;

create table public.pilot_observations (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null default auth.uid(),
  request_id uuid not null unique references public.delivery_requests(id),
  alternative text not null check (alternative in ('local_courier','shiply','informal','other')),
  baseline_basis text not null check (baseline_basis in ('quote','invoice')),
  baseline_cost_usd numeric(10,2) not null check (baseline_cost_usd between 0 and 100000),
  loop_cost_usd numeric(10,2) not null check (loop_cost_usd between 0 and 100000),
  on_time boolean,
  repeat_customer boolean not null,
  source_ref text not null check (char_length(btrim(source_ref)) between 1 and 300),
  created_at timestamptz not null default now()
);
create index pilot_observations_owner_idx on public.pilot_observations(owner_id);
alter table public.pilot_observations enable row level security;
create policy "pilot_observations_read_own" on public.pilot_observations for select to authenticated using (owner_id=(select auth.uid()));
grant select on public.pilot_observations to authenticated;
create function public.record_pilot_observation(p_request_id uuid,p_alternative text,p_baseline_basis text,
  p_baseline_cost_usd numeric,p_loop_cost_usd numeric,p_repeat_customer boolean,p_source_ref text) returns uuid
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); r public.delivery_requests; result uuid;
begin
  select * into r from public.delivery_requests where id=p_request_id and owner_id=uid and handshake_status='delivered' for share;
  if not found then raise exception 'delivered_request_required' using errcode='42501'; end if;
  insert into public.pilot_observations(owner_id,request_id,alternative,baseline_basis,baseline_cost_usd,loop_cost_usd,on_time,repeat_customer,source_ref)
    values(uid,r.id,p_alternative,p_baseline_basis,p_baseline_cost_usd,p_loop_cost_usd,
      case when r.delivery_due_at is not null and r.delivered_at is not null then r.delivered_at<=r.delivery_due_at else null end,p_repeat_customer,btrim(p_source_ref))
    returning id into result;
  return result;
end $$;
revoke all on function public.record_pilot_observation(uuid,text,text,numeric,numeric,boolean,text) from public;
grant execute on function public.record_pilot_observation(uuid,text,text,numeric,numeric,boolean,text) to authenticated;

