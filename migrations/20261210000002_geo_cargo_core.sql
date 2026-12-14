-- Geospatial + cargo-safety core: PostGIS corridors, pgvector cargo profiles, blind-privacy RLS.
-- Needs PostGIS, which the LOCAL Amplify backend image does not include, so this file is applied by
-- `aws amplifygen3 deploy` (preview/production). See README "Local vs deployed".

create extension if not exists "postgis" with schema extensions cascade;
create extension if not exists "vector" with schema extensions cascade;

create schema if not exists private;

-- ---------------------------------------------------------------------------------------------
-- Public, anonymised districts. Rivals only ever see these labels, never coordinates.
-- ---------------------------------------------------------------------------------------------
create table public.zones (
  label  text primary key,
  center geography(Point, 4326) not null
);
create index zones_center_idx on public.zones using gist (center);

insert into public.zones (label, center) values
  ('Zone A', 'SRID=4326;POINT(-122.680757 45.507986)'),
  ('Zone B', 'SRID=4326;POINT(-122.667929 45.530469)'),
  ('Zone C', 'SRID=4326;POINT(-122.642272 45.503490)'),
  ('Zone D', 'SRID=4326;POINT(-122.642272 45.530469)'),
  ('Zone E', 'SRID=4326;POINT(-122.610201 45.512483)'),
  ('Zone F', 'SRID=4326;POINT(-122.610201 45.539463)');

alter table public.zones enable row level security;
create policy "zones_read_all" on public.zones for select to anon, authenticated using (true);
grant select on public.zones to anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Return legs: a driver's otherwise-empty trip home.
--   cargo_profile = [chill, upright, allergen_free, odor_barrier, emits_odor, absorbs_odor, no_stacking, time_critical]
-- ---------------------------------------------------------------------------------------------
create table public.return_legs (
  id                uuid primary key default gen_random_uuid(),
  owner_id          text not null default auth.uid() references public.producer_profiles (user_id),
  route             geography(LineString, 4326) not null
                      check (extensions.st_numpoints(route::geometry) >= 2 and extensions.st_length(route) between 100 and 100000),
  max_detour_meters int not null default 800 check (max_detour_meters between 50 and 3000),
  capacity_kg       numeric(7, 1) not null default 100 check (capacity_kg > 0 and capacity_kg <= 2000),
  cargo_profile     vector(8) not null,
  depart_at         timestamptz not null,
  status            text not null default 'open' check (status in ('open', 'closed')),
  created_at        timestamptz not null default now()
);
create index return_legs_route_idx on public.return_legs using gist (route);
create index return_legs_owner_idx on public.return_legs (owner_id);

alter table public.return_legs enable row level security;
create policy "legs_select_own" on public.return_legs for select to authenticated using ((select auth.uid()) = owner_id);
create policy "legs_insert_own" on public.return_legs for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy "legs_update_own" on public.return_legs for update to authenticated
  using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy "legs_delete_own" on public.return_legs for delete to authenticated using ((select auth.uid()) = owner_id);

grant select, delete on public.return_legs to authenticated;
grant insert (route, max_detour_meters, capacity_kg, cargo_profile, depart_at) on public.return_legs to authenticated;
grant update (max_detour_meters, depart_at, status) on public.return_legs to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Delivery requests: exact pickup/drop-off are private. Only zone labels are public (via the
-- request_board() function). Clients cannot write the match or handshake columns.
-- ---------------------------------------------------------------------------------------------
create table public.delivery_requests (
  id                  uuid primary key default gen_random_uuid(),
  owner_id            text not null default auth.uid() references public.producer_profiles (user_id),
  zone_from           text,
  zone_to             text,
  pickup              geography(Point, 4326) not null,
  dropoff             geography(Point, 4326) not null,
  payload_kg          numeric(7, 1) not null check (payload_kg > 0 and payload_kg <= 2000),
  handling_note       text not null check (char_length(btrim(handling_note)) between 1 and 500),
  cargo_profile       vector(8) not null,
  matched_leg_id      uuid references public.return_legs (id),
  sender_accepted     boolean not null default false,
  driver_accepted     boolean not null default false,
  handshake_status    text not null default 'pending'
                        check (handshake_status in ('pending', 'proposed', 'accepted_by_both', 'delivered')),
  courier_quote_usd   numeric(8, 2),
  loop_price_usd      numeric(8, 2),
  marginal_cost_usd   numeric(8, 2),
  added_km            numeric(8, 2),
  delivery_km         numeric(8, 2),
  handoff_pickup_key  text,
  handoff_dropoff_key text,
  delivered_at        timestamptz,
  created_at          timestamptz not null default now()
);
create index delivery_requests_owner_idx on public.delivery_requests (owner_id);
create index delivery_requests_leg_idx on public.delivery_requests (matched_leg_id);
create index delivery_requests_pickup_idx on public.delivery_requests using gist (pickup);

alter table public.delivery_requests enable row level security;

-- Blind competitor privacy, enforced in Postgres:
-- exact rows are visible to the sender, or to the matched driver once BOTH sides accepted.
create policy "reveal_exact_coords_only_to_owner_or_accepted_driver" on public.delivery_requests
  for select to authenticated
  using (
    owner_id = (select auth.uid())
    or (
      handshake_status in ('accepted_by_both', 'delivered')
      and exists (
        select 1 from public.return_legs l
        where l.id = delivery_requests.matched_leg_id and l.owner_id = (select auth.uid())
      )
    )
  );
create policy "requests_insert_own" on public.delivery_requests for insert
  to authenticated with check (owner_id = (select auth.uid()));
create policy "requests_delete_own_unmatched" on public.delivery_requests for delete
  to authenticated using (owner_id = (select auth.uid()) and matched_leg_id is null);

grant select, delete on public.delivery_requests to authenticated;
grant insert (pickup, dropoff, payload_kg, handling_note, cargo_profile) on public.delivery_requests to authenticated;

-- Fill the public zone labels from the private coordinates.
create function private.set_request_zones() returns trigger
  language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
begin
  new.zone_from := (select z.label from public.zones z order by z.center <-> new.pickup limit 1);
  new.zone_to := (select z.label from public.zones z order by z.center <-> new.dropoff limit 1);
  return new;
end
$$;
create trigger delivery_requests_zones before insert on public.delivery_requests
  for each row execute function private.set_request_zones();

-- ---------------------------------------------------------------------------------------------
-- Cargo safety + pricing. Keep in sync with lib/cargo.ts and lib/economics.ts (unit-tested there).
-- ---------------------------------------------------------------------------------------------
create function private.cargo_check(leg vector, cargo vector) returns boolean
  language sql immutable set search_path = extensions, pg_temp
as $$
  with a as (select leg::real[] as l, cargo::real[] as c)
  select
    -- the van must provide every capability the cargo needs: chill, upright, allergen-free, odour barrier, no-stacking
    a.l[1] >= a.c[1] - 0.15 and a.l[2] >= a.c[2] - 0.15 and a.l[3] >= a.c[3] - 0.15
    and a.l[4] >= a.c[4] - 0.15 and a.l[7] >= a.c[7] - 0.15
    -- smelly cargo never rides with smell-absorbing goods, and vice versa
    and not (a.c[5] > 0.5 and a.l[6] > 0.5)
    and not (a.c[6] > 0.5 and a.l[5] > 0.5)
  from a
$$;

create function private.cargo_pair_conflict(a vector, b vector) returns boolean
  language sql immutable set search_path = extensions, pg_temp
as $$
  select (a::real[])[5] > 0.5 and (b::real[])[6] > 0.5
      or (b::real[])[5] > 0.5 and (a::real[])[6] > 0.5
$$;

create function private.price_split(p_delivery_km numeric, p_added_km numeric)
  returns table (courier_quote numeric, marginal_cost numeric, loop_price numeric, sender_saves numeric, driver_earns numeric)
  language sql immutable set search_path = pg_temp
as $$
  with q as (
    select
      round((6 + 1.8 * p_delivery_km) / (1 - 0.3), 2) as courier_quote,
      round(2.5 + 0.65 * p_added_km, 2) as marginal_cost
  )
  select
    q.courier_quote,
    q.marginal_cost,
    round((q.courier_quote + q.marginal_cost) / 2, 2),
    round(q.courier_quote - round((q.courier_quote + q.marginal_cost) / 2, 2), 2),
    round(round((q.courier_quote + q.marginal_cost) / 2, 2) - q.marginal_cost, 2)
  from q
  where q.courier_quote > q.marginal_cost
$$;

-- Hybrid directional-corridor + cargo-safety candidate search.
create function private.candidate_legs(p_request_id uuid)
  returns table (
    leg_id uuid, cargo_distance double precision, pickup_detour_m int, dropoff_detour_m int,
    added_km numeric, delivery_km numeric, courier_quote numeric, marginal_cost numeric,
    loop_price numeric, sender_saves numeric, driver_earns numeric, score double precision
  )
  language sql stable security definer set search_path = public, extensions, pg_temp
as $$
  select
    l.id,
    (l.cargo_profile <-> r.cargo_profile)::double precision,
    round(st_distance(l.route, r.pickup))::int,
    round(st_distance(l.route, r.dropoff))::int,
    round((2 * (st_distance(l.route, r.pickup) + st_distance(l.route, r.dropoff)) / 1000)::numeric, 2),
    round((st_distance(r.pickup, r.dropoff) / 1000)::numeric, 2),
    p.courier_quote, p.marginal_cost, p.loop_price, p.sender_saves, p.driver_earns,
    (l.cargo_profile <-> r.cargo_profile)::double precision
      + 0.3 * (2 * (st_distance(l.route, r.pickup) + st_distance(l.route, r.dropoff)) / 1000)
  from public.delivery_requests r
  join public.return_legs l on l.status = 'open' and l.owner_id <> r.owner_id
  cross join lateral private.price_split(
    round((st_distance(r.pickup, r.dropoff) / 1000)::numeric, 2),
    round((2 * (st_distance(l.route, r.pickup) + st_distance(l.route, r.dropoff)) / 1000)::numeric, 2)
  ) p
  where r.id = p_request_id
    -- both ends inside the driver's detour corridor
    and st_dwithin(l.route, r.pickup, l.max_detour_meters)
    and st_dwithin(l.route, r.dropoff, l.max_detour_meters)
    -- directional: pickup comes before drop-off along the route, so the van never backtracks
    and st_linelocatepoint(l.route::geometry, r.dropoff::geometry)
        - st_linelocatepoint(l.route::geometry, r.pickup::geometry) >= 0.02
    -- remaining capacity after loops already pooled on this leg
    and r.payload_kg <= l.capacity_kg - coalesce((
          select sum(o.payload_kg) from public.delivery_requests o
          where o.matched_leg_id = l.id and o.handshake_status <> 'delivered' and o.id <> r.id), 0)
    -- cargo safety: capability + odour rules against the van ...
    and private.cargo_check(l.cargo_profile, r.cargo_profile)
    -- ... and against every other request already pooled on this van
    and not exists (
          select 1 from public.delivery_requests o
          where o.matched_leg_id = l.id and o.handshake_status <> 'delivered' and o.id <> r.id
            and private.cargo_pair_conflict(o.cargo_profile, r.cargo_profile))
$$;

-- ---------------------------------------------------------------------------------------------
-- API surface (data API serves only `public`). Every function checks auth.uid() itself.
-- ---------------------------------------------------------------------------------------------
create function private.require_uid() returns text
  language plpgsql stable set search_path = pg_temp
as $$
declare uid text := auth.uid();
begin
  if uid is null then raise exception 'sign_in_required' using errcode = '28000'; end if;
  return uid;
end
$$;

-- Zone-only view of open requests: what a rival is allowed to see.
create function public.request_board()
  returns table (id uuid, zone_from text, zone_to text, payload_kg numeric, handshake_status text, mine boolean)
  language sql stable security definer set search_path = public, pg_temp
as $$
  select r.id, r.zone_from, r.zone_to, r.payload_kg, r.handshake_status, r.owner_id = (select private.require_uid())
  from public.delivery_requests r
  where r.handshake_status <> 'delivered'
  order by r.created_at desc
  limit 100
$$;

-- Ranked safe corridors for one of MY requests. Reveals scores and prices, never the driver's identity or route.
create function public.find_matches_for_request(p_request_id uuid)
  returns table (
    leg_id uuid, cargo_distance double precision, pickup_detour_m int, dropoff_detour_m int, added_km numeric,
    courier_quote numeric, loop_price numeric, sender_saves numeric, score double precision
  )
  language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  if not exists (select 1 from public.delivery_requests where id = p_request_id and owner_id = private.require_uid()) then
    raise exception 'request_not_found' using errcode = '42501';
  end if;
  return query
    select c.leg_id, c.cargo_distance, c.pickup_detour_m, c.dropoff_detour_m, c.added_km,
           c.courier_quote, c.loop_price, c.sender_saves, c.score
    from private.candidate_legs(p_request_id) c
    order by c.score
    limit 10;
end
$$;

-- Sender proposes a loop on a leg. Re-validates server-side, then stores the agreed price.
create function public.propose_loop(p_request_id uuid, p_leg_id uuid) returns uuid
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  c record;
begin
  if not exists (
    select 1 from public.delivery_requests
    where id = p_request_id and owner_id = private.require_uid() and matched_leg_id is null
  ) then
    raise exception 'request_not_available' using errcode = '42501';
  end if;

  select * into c from private.candidate_legs(p_request_id) where leg_id = p_leg_id;
  if not found then raise exception 'leg_not_compatible' using errcode = '22023'; end if;

  update public.delivery_requests
     set matched_leg_id = p_leg_id, handshake_status = 'proposed',
         sender_accepted = false, driver_accepted = false,
         courier_quote_usd = c.courier_quote, loop_price_usd = c.loop_price,
         marginal_cost_usd = c.marginal_cost, added_km = c.added_km, delivery_km = c.delivery_km
   where id = p_request_id;
  return p_leg_id;
end
$$;

-- What a driver may see about a proposed loop BEFORE accepting: zones and money only.
create function public.my_incoming_proposals()
  returns table (request_id uuid, zone_from text, zone_to text, payload_kg numeric, loop_price_usd numeric, added_km numeric,
                 driver_accepted boolean, handshake_status text)
  language sql stable security definer set search_path = public, pg_temp
as $$
  select r.id, r.zone_from, r.zone_to, r.payload_kg, r.loop_price_usd - r.marginal_cost_usd, r.added_km,
         r.driver_accepted, r.handshake_status
  from public.delivery_requests r
  join public.return_legs l on l.id = r.matched_leg_id
  where l.owner_id = (select private.require_uid()) and r.handshake_status in ('proposed', 'accepted_by_both')
$$;

-- Either party accepts. Exact addresses unlock (via the RLS policy) only when BOTH have accepted.
create function public.accept_loop(p_request_id uuid) returns text
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  uid text := private.require_uid();
  r public.delivery_requests;
begin
  select * into r from public.delivery_requests where id = p_request_id for update;
  if not found or r.matched_leg_id is null or r.handshake_status not in ('proposed', 'accepted_by_both') then
    raise exception 'nothing_to_accept' using errcode = '22023';
  end if;

  if r.owner_id = uid then
    update public.delivery_requests set sender_accepted = true where id = r.id;
  elsif exists (select 1 from public.return_legs where id = r.matched_leg_id and owner_id = uid) then
    update public.delivery_requests set driver_accepted = true where id = r.id;
  else
    raise exception 'not_a_party' using errcode = '42501';
  end if;

  update public.delivery_requests
     set handshake_status = case when sender_accepted and driver_accepted then 'accepted_by_both' else 'proposed' end
   where id = r.id
  returning handshake_status into r.handshake_status;
  return r.handshake_status;
end
$$;

-- Crate-photo proof. The driver (or sender) records an S3 key; closing the delivery credits both ledgers.
create function public.record_handoff(p_request_id uuid, p_stage text, p_photo_key text) returns text
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  uid text := private.require_uid();
  r public.delivery_requests;
  driver_id text;
begin
  if p_stage not in ('pickup', 'delivery') then raise exception 'bad_stage' using errcode = '22023'; end if;
  if p_photo_key is null or p_photo_key !~ ('^handoffs/' || p_request_id::text || '/(pickup|delivery)-[A-Za-z0-9._-]{1,80}$') then
    raise exception 'bad_photo_key' using errcode = '22023';
  end if;

  select * into r from public.delivery_requests where id = p_request_id for update;
  if not found or r.handshake_status <> 'accepted_by_both' then
    raise exception 'handshake_incomplete' using errcode = '42501';
  end if;
  select owner_id into driver_id from public.return_legs where id = r.matched_leg_id;
  if uid <> r.owner_id and uid <> driver_id then raise exception 'not_a_party' using errcode = '42501'; end if;

  if p_stage = 'pickup' then
    update public.delivery_requests set handoff_pickup_key = p_photo_key where id = r.id;
    return 'accepted_by_both';
  end if;

  if r.handoff_pickup_key is null then raise exception 'pickup_photo_missing' using errcode = '22023'; end if;
  update public.delivery_requests
     set handoff_dropoff_key = p_photo_key, handshake_status = 'delivered', delivered_at = now()
   where id = r.id;

  insert into public.savings_ledger (business_id, request_id, role, amount_usd, empty_km_cut, co2_kg)
  values
    (r.owner_id, r.id, 'sender', r.courier_quote_usd - r.loop_price_usd, 0,
     greatest(0, round(((r.delivery_km - r.added_km) * 0.26)::numeric, 2))),
    (driver_id, r.id, 'driver', r.loop_price_usd - r.marginal_cost_usd, r.delivery_km, 0)
  on conflict do nothing;
  return 'delivered';
end
$$;

-- Execute grants: new functions have none. Never anon.
revoke all on function public.request_board() from public;
revoke all on function public.find_matches_for_request(uuid) from public;
revoke all on function public.propose_loop(uuid, uuid) from public;
revoke all on function public.my_incoming_proposals() from public;
revoke all on function public.accept_loop(uuid) from public;
revoke all on function public.record_handoff(uuid, text, text) from public;
grant execute on function public.request_board() to authenticated;
grant execute on function public.find_matches_for_request(uuid) to authenticated;
grant execute on function public.propose_loop(uuid, uuid) to authenticated;
grant execute on function public.my_incoming_proposals() to authenticated;
grant execute on function public.accept_loop(uuid) to authenticated;
grant execute on function public.record_handoff(uuid, text, text) to authenticated;
