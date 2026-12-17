-- Platform success fee (split between sender and driver), immutable B2B statements and a public fee schedule.
--
-- The fee is a share of the SURPLUS a loop creates (courier benchmark price minus the driver's marginal cost), never of the
-- price itself, so a loop that creates value always leaves both businesses better off (rate is capped at 30% < 50%).
-- Nothing here collects money: fees accrue as ledger-style records and appear on statements. Payment between the
-- businesses and of the platform fee is outside this system.

-- ---------------------------------------------------------------------------------------------
-- Public, versioned fee schedule. Only the service role can add a schedule; each loop snapshots the schedule in force when
-- both sides accepted, so later changes never alter a loop already agreed.
-- ---------------------------------------------------------------------------------------------
create table public.fee_schedules (
  id uuid primary key default gen_random_uuid(),
  fee_rate numeric(5,4) not null check (fee_rate >= 0 and fee_rate <= 0.30),
  sender_share numeric(5,4) not null check (sender_share between 0 and 1),
  label text not null check (char_length(btrim(label)) between 1 and 80),
  effective_from timestamptz not null default now(),
  created_at timestamptz not null default now()
);
alter table public.fee_schedules enable row level security;
create policy "fee_schedules_public_read" on public.fee_schedules for select to anon, authenticated using (true);
grant select on public.fee_schedules to anon, authenticated;
insert into public.fee_schedules(fee_rate, sender_share, label, effective_from) values (0.15, 0.50, 'Launch pilot success fee', 'epoch');

create function public.current_fee_schedule() returns jsonb
  language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object('id', s.id, 'fee_rate', s.fee_rate, 'sender_share', s.sender_share, 'label', s.label, 'effective_from', s.effective_from)
  from public.fee_schedules s where s.effective_from <= now() order by s.effective_from desc, s.created_at desc limit 1
$$;
revoke all on function public.current_fee_schedule() from public;
grant execute on function public.current_fee_schedule() to anon, authenticated;

create function public.set_fee_schedule(p_fee_rate numeric, p_sender_share numeric, p_label text) returns uuid
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare result uuid;
begin
  insert into public.fee_schedules(fee_rate, sender_share, label) values (p_fee_rate, p_sender_share, p_label) returning id into result;
  return result;
end $$;
revoke all on function public.set_fee_schedule(numeric, numeric, text) from public;
grant execute on function public.set_fee_schedule(numeric, numeric, text) to service_role;

-- Fee on a surplus. Cents are rounded once on the total and once on the sender's part, so the two shares always add up exactly.
create function private.fee_split(p_surplus numeric, p_rate numeric, p_sender_share numeric)
  returns table(fee numeric, sender_fee numeric, driver_fee numeric)
  language sql immutable set search_path = pg_temp
as $$
  select f.fee, round(f.fee * p_sender_share, 2), f.fee - round(f.fee * p_sender_share, 2)
  from (select round(greatest(p_surplus, 0) * p_rate, 2) as fee) f
$$;

-- ---------------------------------------------------------------------------------------------
-- One fee record per loop, written only by a trigger: quoted when both sides accept, earned on delivery, void on cancellation.
-- Loops accepted before this migration carry no fee (grandfathered): they never receive a record.
-- ---------------------------------------------------------------------------------------------
create table public.platform_fees (
  request_id uuid primary key references public.delivery_requests(id) on delete cascade,
  schedule_id uuid not null references public.fee_schedules(id),
  sender_id text not null,
  driver_id text not null,
  fee_rate numeric(5,4) not null,
  sender_share numeric(5,4) not null,
  surplus_usd numeric(10,2) not null,
  fee_usd numeric(10,2) not null,
  sender_fee_usd numeric(10,2) not null,
  driver_fee_usd numeric(10,2) not null,
  state text not null check (state in ('quoted', 'earned', 'void')),
  quoted_at timestamptz not null default now(),
  settled_at timestamptz,
  check (sender_fee_usd + driver_fee_usd = fee_usd)
);
create index platform_fees_sender_idx on public.platform_fees(sender_id);
create index platform_fees_driver_idx on public.platform_fees(driver_id);
alter table public.platform_fees enable row level security;
create policy "platform_fees_read_parties" on public.platform_fees for select to authenticated
  using (sender_id = (select auth.uid()) or driver_id = (select auth.uid()));
grant select on public.platform_fees to authenticated;

create function private.track_platform_fee() returns trigger
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare schedule public.fee_schedules; driver text; surplus numeric; split record;
begin
  if old.handshake_status <> 'accepted_by_both' and new.handshake_status = 'accepted_by_both' then
    surplus := coalesce(new.courier_quote_usd, 0) - coalesce(new.marginal_cost_usd, 0);
    select owner_id into driver from public.return_legs where id = new.matched_leg_id;
    select * into schedule from public.fee_schedules where effective_from <= now() order by effective_from desc, created_at desc limit 1;
    if driver is not null and schedule.id is not null and surplus > 0 then
      select * into split from private.fee_split(surplus, schedule.fee_rate, schedule.sender_share);
      insert into public.platform_fees(request_id, schedule_id, sender_id, driver_id, fee_rate, sender_share, surplus_usd, fee_usd,
        sender_fee_usd, driver_fee_usd, state)
      values (new.id, schedule.id, new.owner_id, driver, schedule.fee_rate, schedule.sender_share, surplus, split.fee, split.sender_fee,
        split.driver_fee, 'quoted')
      on conflict (request_id) do nothing;
    end if;
  elsif old.handshake_status <> 'delivered' and new.handshake_status = 'delivered' then
    update public.platform_fees set state = 'earned', settled_at = now() where request_id = new.id and state = 'quoted';
  elsif old.handshake_status <> 'cancelled' and new.handshake_status = 'cancelled' then
    update public.platform_fees set state = 'void', settled_at = now() where request_id = new.id and state = 'quoted';
  end if;
  return new;
end $$;
revoke all on function private.track_platform_fee() from public;
create trigger delivery_requests_platform_fee after update of handshake_status on public.delivery_requests
  for each row execute function private.track_platform_fee();

-- ---------------------------------------------------------------------------------------------
-- Statements: one month, one business, every delivered loop it took part in, as sender and/or driver.
-- The counterparty is deliberately not named: the platform keeps business identities blind.
-- ---------------------------------------------------------------------------------------------
create function private.statement_snapshot(p_uid text, p_period date) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare start_at timestamptz := (p_period::timestamp at time zone 'UTC'); end_at timestamptz := ((p_period + interval '1 month')::timestamp at time zone 'UTC');
  lines jsonb; totals jsonb; policy jsonb; name text;
begin
  select business_name into name from public.producer_profiles where user_id = p_uid;
  with raw as (
    select r.id, r.delivered_at, l.role, r.zone_from, r.zone_to, r.loop_price_usd as agreed, f.request_id is not null as charged,
      coalesce(case l.role when 'sender' then f.sender_fee_usd else f.driver_fee_usd end, 0) as own_fee,
      case l.role when 'sender' then r.courier_quote_usd else r.marginal_cost_usd end as benchmark, f.schedule_id
    from public.savings_ledger l
    join public.delivery_requests r on r.id = l.request_id
    left join public.platform_fees f on f.request_id = r.id and f.state = 'earned'
    where l.business_id = p_uid and l.created_at >= start_at and l.created_at < end_at
  ), calc as (
    select raw.*, case role when 'sender' then agreed + own_fee else agreed - own_fee end as settlement,
      case role when 'sender' then benchmark - (agreed + own_fee) else agreed - own_fee - benchmark end as net_benefit
    from raw
  )
  select coalesce(jsonb_agg(jsonb_build_object('date', to_char(delivered_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'reference', left(replace(id::text, '-', ''), 10), 'role', role,
      'zone_from', zone_from, 'zone_to', zone_to, 'agreed_price_usd', agreed, 'platform_fee_usd', own_fee, 'settlement_usd', settlement,
      'benchmark_usd', benchmark, 'net_benefit_usd', net_benefit, 'fee_status', case when charged then 'charged' else 'none' end)
      order by delivered_at, id), '[]'::jsonb),
    jsonb_build_object('loops', count(*), 'sender_loops', count(*) filter (where role = 'sender'), 'driver_loops', count(*) filter (where role = 'driver'),
      'payable_usd', coalesce(sum(settlement) filter (where role = 'sender'), 0), 'receivable_usd', coalesce(sum(settlement) filter (where role = 'driver'), 0),
      'platform_fees_usd', coalesce(sum(own_fee), 0), 'net_benefit_usd', coalesce(sum(net_benefit), 0)),
    coalesce((select jsonb_agg(distinct jsonb_build_object('label', s.label, 'fee_rate', s.fee_rate, 'sender_share', s.sender_share))
      from public.fee_schedules s where s.id in (select schedule_id from calc where schedule_id is not null)), '[]'::jsonb)
  into lines, totals, policy from calc;
  return jsonb_build_object('business_name', name, 'period_start', p_period, 'period_end', (p_period + interval '1 month')::date - 1,
    'currency', 'USD', 'final', end_at <= now(), 'lines', lines, 'totals', totals, 'fee_schedules', policy);
end $$;
revoke all on function private.statement_snapshot(text, date) from public;

create function public.preview_statement(p_period date) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); period date := date_trunc('month', p_period)::date;
begin
  if p_period is null or period > date_trunc('month', now())::date then raise exception 'period_in_future' using errcode = '22023'; end if;
  return private.statement_snapshot(uid, period);
end $$;

create table public.statements (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.producer_profiles(user_id),
  period_start date not null,
  revision int not null check (revision >= 1),
  number text not null unique,
  snapshot jsonb not null,
  content_hash text not null,
  issued_at timestamptz not null default now(),
  unique (business_id, period_start, revision)
);
create index statements_business_idx on public.statements(business_id, period_start desc);
alter table public.statements enable row level security;
create policy "statements_read_own" on public.statements for select to authenticated using (business_id = (select auth.uid()));
grant select on public.statements to authenticated;

-- Issuing is idempotent: identical content returns the existing statement; changed content (e.g. a later delivery in the same
-- month) becomes a new numbered revision. Issued statements can never be edited or deleted by clients.
create function public.issue_statement(p_period date) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); period date := date_trunc('month', p_period)::date; snap jsonb; hash text; existing public.statements; rev int; created public.statements;
begin
  if p_period is null or period > date_trunc('month', now())::date then raise exception 'period_in_future' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(uid || period::text, 0));
  snap := private.statement_snapshot(uid, period);
  if (snap->'totals'->>'loops')::int = 0 then raise exception 'no_activity_in_period' using errcode = '22023'; end if;
  hash := encode(sha256(convert_to(snap::text, 'UTF8')), 'hex');
  select * into existing from public.statements where business_id = uid and period_start = period order by revision desc limit 1;
  if found and existing.content_hash = hash then
    return jsonb_build_object('id', existing.id, 'number', existing.number, 'revision', existing.revision, 'issued_at', existing.issued_at,
      'content_hash', existing.content_hash, 'snapshot', existing.snapshot, 'created', false);
  end if;
  rev := coalesce(existing.revision, 0) + 1;
  insert into public.statements(business_id, period_start, revision, number, snapshot, content_hash)
    values (uid, period, rev, 'BHL-' || to_char(period, 'YYYYMM') || '-' || upper(substr(encode(sha256(convert_to(uid, 'UTF8')), 'hex'), 1, 6)) || '-R' || rev,
      snap, hash) returning * into created;
  return jsonb_build_object('id', created.id, 'number', created.number, 'revision', created.revision, 'issued_at', created.issued_at,
    'content_hash', created.content_hash, 'snapshot', created.snapshot, 'created', true);
end $$;
revoke all on function public.preview_statement(date), public.issue_statement(date) from public;
grant execute on function public.preview_statement(date), public.issue_statement(date) to authenticated;
