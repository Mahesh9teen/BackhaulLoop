-- Producer identity + monthly Savings Ledger.
-- Deliberately free of extensions so `aws amplifygen3 local run` applies it on the local backend,
-- which does not ship PostGIS. The geospatial schema lives in the next migration.

create table public.producer_profiles (
  user_id        text primary key default auth.uid(),
  business_name  text not null check (char_length(btrim(business_name)) between 2 and 80),
  vehicle_type   text not null check (vehicle_type in ('chilled_van', 'ambient_van', 'cargo_bike')),
  preferred_lang text not null default 'en' check (preferred_lang ~ '^[a-z]{2,3}(-[A-Za-z]{2,4})?$'),
  created_at     timestamptz not null default now()
);

alter table public.producer_profiles enable row level security;

create policy "profiles_select_own" on public.producer_profiles for select
  to authenticated using ((select auth.uid()) = user_id);
create policy "profiles_insert_own" on public.producer_profiles for insert
  to authenticated with check ((select auth.uid()) = user_id);
create policy "profiles_update_own" on public.producer_profiles for update
  to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

grant select, insert, update on public.producer_profiles to authenticated;

-- One row per business per closed loop. Written only by public.record_handoff() (security definer),
-- so clients can read their own ledger but can never forge savings.
create table public.savings_ledger (
  id           uuid primary key default gen_random_uuid(),
  business_id  text not null references public.producer_profiles (user_id),
  request_id   uuid not null,
  role         text not null check (role in ('sender', 'driver')),
  amount_usd   numeric(10, 2) not null,
  empty_km_cut numeric(8, 2) not null default 0,
  co2_kg       numeric(8, 2) not null default 0,
  created_at   timestamptz not null default now(),
  unique (request_id, business_id, role)
);
create index savings_ledger_business_idx on public.savings_ledger (business_id, created_at desc);

alter table public.savings_ledger enable row level security;

create policy "ledger_select_own" on public.savings_ledger for select
  to authenticated using ((select auth.uid()) = business_id);

grant select on public.savings_ledger to authenticated;

create view public.monthly_savings with (security_invoker = true) as
select
  business_id,
  date_trunc('month', created_at)::date as month,
  sum(case when role = 'sender' then amount_usd else 0 end)::numeric(10, 2) as saved_usd,
  sum(case when role = 'driver' then amount_usd else 0 end)::numeric(10, 2) as earned_usd,
  sum(empty_km_cut)::numeric(10, 2) as empty_km_cut,
  sum(co2_kg)::numeric(10, 2) as co2_kg,
  count(distinct request_id)::int as loops
from public.savings_ledger
group by business_id, date_trunc('month', created_at);

grant select on public.monthly_savings to authenticated;
