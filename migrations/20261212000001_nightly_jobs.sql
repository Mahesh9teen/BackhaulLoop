-- Nightly jobs, called by the AWS Lambda in functions/nightly-rematch as `service_role`.
-- Both functions are executable by service_role only: no signed-in user and no anonymous visitor can run them.

-- Per-business monthly snapshot of the (append-only) savings ledger.
create table public.ledger_rollups (
  business_id  text not null references public.producer_profiles (user_id),
  month        date not null,
  saved_usd    numeric(10, 2) not null default 0,
  earned_usd   numeric(10, 2) not null default 0,
  empty_km_cut numeric(10, 2) not null default 0,
  co2_kg       numeric(10, 2) not null default 0,
  loops        int not null default 0,
  refreshed_at timestamptz not null default now(),
  primary key (business_id, month)
);

alter table public.ledger_rollups enable row level security;
create policy "rollups_select_own" on public.ledger_rollups for select
  to authenticated using ((select auth.uid()) = business_id);
grant select on public.ledger_rollups to authenticated;

-- Neighbourhood-wide totals with no business identifiers. A month is readable only once at least three
-- businesses contributed, so a rival can never back out one competitor's savings from the "network" numbers.
create table public.network_impact (
  month        date primary key,
  saved_usd    numeric(12, 2) not null default 0,
  earned_usd   numeric(12, 2) not null default 0,
  empty_km_cut numeric(12, 2) not null default 0,
  co2_kg       numeric(12, 2) not null default 0,
  loops        int not null default 0,
  businesses   int not null default 0,
  refreshed_at timestamptz not null default now()
);

alter table public.network_impact enable row level security;
create policy "network_impact_read_when_anonymous_enough" on public.network_impact for select
  to anon, authenticated using (businesses >= 3);
grant select on public.network_impact to anon, authenticated;

-- Rebuilds both tables from the ledger. Idempotent: running it twice changes nothing but refreshed_at.
create function public.refresh_ledger_rollups() returns jsonb
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  n_rollups int;
  n_months int;
begin
  insert into public.ledger_rollups (business_id, month, saved_usd, earned_usd, empty_km_cut, co2_kg, loops, refreshed_at)
  select s.business_id, s.month, s.saved_usd, s.earned_usd, s.empty_km_cut, s.co2_kg, s.loops, now()
  from public.monthly_savings s
  on conflict (business_id, month) do update
    set saved_usd = excluded.saved_usd, earned_usd = excluded.earned_usd, empty_km_cut = excluded.empty_km_cut,
        co2_kg = excluded.co2_kg, loops = excluded.loops, refreshed_at = excluded.refreshed_at;
  get diagnostics n_rollups = row_count;

  insert into public.network_impact (month, saved_usd, earned_usd, empty_km_cut, co2_kg, loops, businesses, refreshed_at)
  select date_trunc('month', l.created_at)::date,
         sum(case when l.role = 'sender' then l.amount_usd else 0 end),
         sum(case when l.role = 'driver' then l.amount_usd else 0 end),
         sum(l.empty_km_cut), sum(l.co2_kg),
         count(distinct l.request_id), count(distinct l.business_id), now()
  from public.savings_ledger l
  group by date_trunc('month', l.created_at)
  on conflict (month) do update
    set saved_usd = excluded.saved_usd, earned_usd = excluded.earned_usd, empty_km_cut = excluded.empty_km_cut,
        co2_kg = excluded.co2_kg, loops = excluded.loops, businesses = excluded.businesses,
        refreshed_at = excluded.refreshed_at;
  get diagnostics n_months = row_count;

  return jsonb_build_object('business_months', n_rollups, 'network_months', n_months);
end
$$;

-- Overnight pass: retire legs that already left, then propose the best safe leg for every waiting request.
-- Proposals reuse the interactive path's rules (private.candidate_legs: corridor, direction, capacity, cargo safety),
-- and still need both businesses to accept before any exact address unlocks.
create function public.rematch_open_requests(p_max int default 200) returns jsonb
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
  update public.return_legs l set status = 'closed'
   where l.status = 'open' and l.depart_at < now()
     and not exists (
       select 1 from public.delivery_requests d
       where d.matched_leg_id = l.id and d.handshake_status <> 'delivered');
  get diagnostics legs_closed = row_count;

  for r in
    select d.id from public.delivery_requests d
    where d.handshake_status = 'pending' and d.matched_leg_id is null
    order by d.created_at
    limit greatest(1, least(coalesce(p_max, 200), 1000))
    for update skip locked
  loop
    considered := considered + 1;

    select cl.* into c
    from private.candidate_legs(r.id) cl
    join public.return_legs l on l.id = cl.leg_id and l.depart_at > now()
    order by cl.score
    limit 1;

    if found then
      update public.delivery_requests
         set matched_leg_id = c.leg_id, handshake_status = 'proposed',
             sender_accepted = false, driver_accepted = false,
             courier_quote_usd = c.courier_quote, loop_price_usd = c.loop_price,
             marginal_cost_usd = c.marginal_cost, added_km = c.added_km, delivery_km = c.delivery_km
       where id = r.id;
      proposed := proposed + 1;
      sender_saves := sender_saves + c.sender_saves;
    end if;
  end loop;

  return jsonb_build_object(
    'legs_closed', legs_closed,
    'requests_considered', considered,
    'loops_proposed', proposed,
    'sender_saves_usd', sender_saves);
end
$$;

revoke all on function public.refresh_ledger_rollups() from public;
revoke all on function public.rematch_open_requests(int) from public;
grant execute on function public.refresh_ledger_rollups() to service_role;
grant execute on function public.rematch_open_requests(int) to service_role;
