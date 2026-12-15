-- Low-volume pilot: serialize both booking entry points before taking request/leg row locks.
create function private.lock_bookings() returns void
  language sql volatile set search_path = pg_catalog, pg_temp
as $$ select pg_advisory_xact_lock(647201611222::bigint) $$;
revoke all on function private.lock_bookings() from public;

create function private.reserve_loop(p_request_id uuid, p_leg_id uuid, p_owner_id text) returns numeric
  language plpgsql set search_path = public, pg_temp
as $$
declare
  r public.delivery_requests;
  l public.return_legs;
  c record;
begin
  perform private.lock_bookings();
  select * into r from public.delivery_requests where id = p_request_id for update;
  if not found or r.owner_id <> p_owner_id or r.matched_leg_id is not null or r.handshake_status <> 'pending' then
    raise exception 'request_not_available' using errcode = '42501';
  end if;
  select * into l from public.return_legs where id = p_leg_id for update;
  if not found or l.status <> 'open' or l.depart_at <= clock_timestamp() then
    raise exception 'leg_not_compatible' using errcode = '22023';
  end if;
  select * into c from private.candidate_legs(p_request_id) where leg_id = p_leg_id;
  if not found then raise exception 'leg_not_compatible' using errcode = '22023'; end if;
  update public.delivery_requests
     set matched_leg_id = p_leg_id, handshake_status = 'proposed',
         sender_accepted = false, driver_accepted = false,
         courier_quote_usd = c.courier_quote, loop_price_usd = c.loop_price,
         marginal_cost_usd = c.marginal_cost, added_km = c.added_km, delivery_km = c.delivery_km
   where id = p_request_id;
  return c.sender_saves;
end
$$;
revoke all on function private.reserve_loop(uuid, uuid, text) from public;

create or replace function public.propose_loop(p_request_id uuid, p_leg_id uuid) returns uuid
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid();
begin
  perform private.reserve_loop(p_request_id, p_leg_id, uid);
  return p_leg_id;
end
$$;

create or replace function public.find_matches_for_request(p_request_id uuid)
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
    join public.return_legs l on l.id = c.leg_id and l.depart_at > now()
    order by c.score
    limit 10;
end
$$;

create or replace function public.rematch_open_requests(p_max int default 200) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  r record;
  c record;
  legs_closed int;
  considered int := 0;
  proposed int := 0;
  sender_saves numeric := 0;
begin
  perform private.lock_bookings();
  update public.return_legs l set status = 'closed'
   where l.status = 'open' and l.depart_at < now()
     and not exists (select 1 from public.delivery_requests d where d.matched_leg_id = l.id and d.handshake_status <> 'delivered');
  get diagnostics legs_closed = row_count;
  for r in
    select d.id, d.owner_id from public.delivery_requests d
    where d.handshake_status = 'pending' and d.matched_leg_id is null
    order by d.created_at
    limit greatest(1, least(coalesce(p_max, 200), 1000))
    for update skip locked
  loop
    considered := considered + 1;
    select cl.* into c from private.candidate_legs(r.id) cl
    join public.return_legs l on l.id = cl.leg_id and l.depart_at > clock_timestamp()
    order by cl.score limit 1;
    if found then
      sender_saves := sender_saves + private.reserve_loop(r.id, c.leg_id, r.owner_id);
      proposed := proposed + 1;
    end if;
  end loop;
  return jsonb_build_object('legs_closed', legs_closed, 'requests_considered', considered,
                           'loops_proposed', proposed, 'sender_saves_usd', sender_saves);
end
$$;

create or replace function public.record_handoff(p_request_id uuid, p_stage text, p_photo_key text) returns text
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  uid text := private.require_uid();
  r public.delivery_requests;
  driver_id text;
  existing_key text;
begin
  if p_stage is null or p_stage not in ('pickup', 'delivery') then raise exception 'bad_stage' using errcode = '22023'; end if;
  if p_photo_key is null or p_photo_key !~ ('^handoffs/' || p_request_id::text || '/' || p_stage || '-[A-Za-z0-9._-]{1,80}$') then
    raise exception 'bad_photo_key' using errcode = '22023';
  end if;
  select * into r from public.delivery_requests where id = p_request_id for update;
  if not found or r.handshake_status not in ('accepted_by_both', 'delivered') then
    raise exception 'handshake_incomplete' using errcode = '42501';
  end if;
  select owner_id into driver_id from public.return_legs where id = r.matched_leg_id;
  if uid <> r.owner_id and uid <> driver_id then raise exception 'not_a_party' using errcode = '42501'; end if;
  existing_key := case when p_stage = 'pickup' then r.handoff_pickup_key else r.handoff_dropoff_key end;
  if existing_key is not null then
    if existing_key = p_photo_key then return r.handshake_status; end if;
    raise exception 'handoff_already_recorded' using errcode = '22023';
  end if;
  if r.handshake_status = 'delivered' then raise exception 'handshake_incomplete' using errcode = '42501'; end if;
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

alter table public.delivery_requests add column delivery_due_at timestamptz;
grant insert (delivery_due_at) on public.delivery_requests to authenticated;

create table public.validation_experiments (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null default auth.uid(),
  hypothesis text not null check (char_length(btrim(hypothesis)) between 1 and 300),
  metric text not null check (char_length(btrim(metric)) between 1 and 160),
  kind text not null check (kind in ('interviews', 'pilot', 'repeat')),
  min_sample int not null check (min_sample between 1 and 1000000),
  target_rate numeric(5,2) not null check (target_rate between 0 and 100),
  observations int not null default 0 check (observations between 0 and 1000000),
  successes int not null default 0 check (successes between 0 and observations),
  evidence_level int not null default 0 check (evidence_level between 0 and 4),
  evidence_note text not null default '' check (char_length(evidence_note) <= 1000),
  decision text not null default 'pending' check (decision in ('pending', 'continue', 'revise', 'stop')),
  created_at timestamptz not null default now(),
  check (observations = 0 or char_length(btrim(evidence_note)) > 0)
);
create index validation_experiments_owner_idx on public.validation_experiments(owner_id);
alter table public.validation_experiments enable row level security;
create policy "experiments_select_own" on public.validation_experiments for select to authenticated using ((select auth.uid()) = owner_id);
create policy "experiments_insert_own" on public.validation_experiments for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy "experiments_update_own" on public.validation_experiments for update to authenticated
  using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
grant select on public.validation_experiments to authenticated;
grant insert (hypothesis, metric, kind, min_sample, target_rate) on public.validation_experiments to authenticated;
grant update (observations, successes, evidence_level, evidence_note, decision) on public.validation_experiments to authenticated;
