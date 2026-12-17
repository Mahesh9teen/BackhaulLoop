-- Platform fee, fee schedule and statement tests. Uses its own users and Austin-area geometry; everything is rolled back.
\set ON_ERROR_STOP on
set search_path = "$user", public, extensions;

drop schema if exists t cascade;
create schema t;
grant usage on schema t to public;
create function t.as_user(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(uid, ''), false);
  execute case when uid is null then 'set role anon' else 'set role authenticated' end;
end $$;
create function t.assert(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'ASSERTION FAILED: %', msg; end if; end $$;
create function t.raises(stmt text, needle text) returns boolean language plpgsql as $$
begin execute stmt; return false;
exception when others then return position(needle in sqlerrm) > 0; end $$;
grant execute on all functions in schema t to public;

begin;
insert into public.producer_profiles (user_id, business_name, vehicle_type) values
  ('fee-sender', 'SYNTHETIC fee sender', 'ambient_van'), ('fee-driver', 'SYNTHETIC fee driver', 'ambient_van'), ('fee-rival', 'SYNTHETIC fee rival', 'ambient_van');
insert into public.return_legs (id, owner_id, route, max_detour_meters, capacity_kg, cargo_profile, depart_at) values
  ('40000000-0000-0000-0000-0000000000a1', 'fee-driver', 'SRID=4326;LINESTRING(-97.80 30.27, -97.76 30.28, -97.72 30.29)', 800, 100, '[0.3,0.6,0.6,0.6,0.3,0.2,0.5,0.4]', now() + interval '1 hour');
insert into public.delivery_requests (id, owner_id, pickup, dropoff, payload_kg, handling_note, cargo_profile) values
  ('40000000-0000-0000-0000-0000000000b1', 'fee-sender', 'SRID=4326;POINT(-97.790 30.2725)', 'SRID=4326;POINT(-97.750 30.2825)', 10, 'SYNTHETIC one', '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]'),
  ('40000000-0000-0000-0000-0000000000b2', 'fee-sender', 'SRID=4326;POINT(-97.780 30.2750)', 'SRID=4326;POINT(-97.740 30.2850)', 10, 'SYNTHETIC two', '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]'),
  ('40000000-0000-0000-0000-0000000000b3', 'fee-sender', 'SRID=4326;POINT(-97.770 30.2775)', 'SRID=4326;POINT(-97.730 30.2875)', 10, 'SYNTHETIC three', '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]'),
  ('40000000-0000-0000-0000-0000000000b4', 'fee-sender', 'SRID=4326;POINT(-97.785 30.27375)', 'SRID=4326;POINT(-97.745 30.28375)', 10, 'SYNTHETIC four', '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]');

-- 1. The public schedule and the split arithmetic ----------------------------------------------------------------------------
select t.as_user(null);
select t.assert((public.current_fee_schedule()->>'fee_rate')::numeric = 0.15 and (public.current_fee_schedule()->>'sender_share')::numeric = 0.5, 'anyone can read the default fee schedule');
select t.assert(t.raises($$select public.set_fee_schedule(0.1, 0.5, 'x')$$, 'permission denied'), 'visitors cannot change the schedule');
select t.as_user('fee-sender');
select t.assert(t.raises($$select public.set_fee_schedule(0.1, 0.5, 'x')$$, 'permission denied'), 'businesses cannot change the schedule');
select t.assert(t.raises($$insert into public.fee_schedules(fee_rate, sender_share, label) values (0.01, 0.5, 'x')$$, 'permission denied'), 'businesses cannot write schedules directly');
reset role;
select t.assert((select (f).fee = 1.50 and (f).sender_fee = 0.75 and (f).driver_fee = 0.75 from (select private.fee_split(10.01, 0.15, 0.5) f) s), 'fee split: even surplus');
select t.assert((select (f).fee = 1.17 and (f).sender_fee + (f).driver_fee = (f).fee from (select private.fee_split(7.77, 0.15, 0.5) f) s), 'fee split: shares always add to the fee after rounding');
select t.assert((select (f).fee = 0 from (select private.fee_split(-5, 0.15, 0.5) f) s), 'no fee on a non-positive surplus');
set role service_role;
select t.assert(t.raises($$select public.set_fee_schedule(0.31, 0.5, 'too high')$$, 'fee_schedules_fee_rate_check'), 'a fee above the 30% cap is rejected');
select t.assert(t.raises($$select public.set_fee_schedule(0.1, 1.5, 'bad share')$$, 'fee_schedules_sender_share_check'), 'a share outside 0..1 is rejected');
reset role;

-- 2. Fee quoted when both sides accept, with the schedule in force ------------------------------------------------------------
select t.as_user('fee-sender');
select public.propose_loop('40000000-0000-0000-0000-0000000000b1', '40000000-0000-0000-0000-0000000000a1');
select t.assert((select count(*) from public.platform_fees) = 0, 'no fee exists while a loop is only proposed');
select public.accept_loop('40000000-0000-0000-0000-0000000000b1');
select t.as_user('fee-driver');
select public.accept_loop('40000000-0000-0000-0000-0000000000b1');
select t.assert((select state = 'quoted' and fee_rate = 0.15 and sender_share = 0.5 from public.platform_fees where request_id = '40000000-0000-0000-0000-0000000000b1'), 'acceptance quotes a fee at the current schedule');
select t.assert((select f.surplus_usd = r.courier_quote_usd - r.marginal_cost_usd and f.fee_usd = round(f.surplus_usd * 0.15, 2) and f.sender_fee_usd + f.driver_fee_usd = f.fee_usd
  from public.platform_fees f join public.delivery_requests r on r.id = f.request_id where f.request_id = '40000000-0000-0000-0000-0000000000b1'), 'the fee is 15% of the surplus and the shares add up');
select t.assert((select f.sender_fee_usd < (f.surplus_usd / 2) and f.driver_fee_usd < (f.surplus_usd / 2) from public.platform_fees f where request_id = '40000000-0000-0000-0000-0000000000b1'), 'neither business pays more than its half of the savings');
select t.as_user('fee-rival');
select t.assert((select count(*) from public.platform_fees) = 0, 'rivals cannot read fee records');
select t.as_user('fee-sender');
select t.assert(t.raises($$update public.platform_fees set fee_usd = 0$$, 'permission denied'), 'clients cannot edit fee records');
select t.assert(t.raises($$insert into public.platform_fees(request_id) values (gen_random_uuid())$$, 'permission denied'), 'clients cannot create fee records');
select t.assert((select count(*) from public.platform_fees) = 1, 'the sender reads its own fee record');
reset role;

-- 3. A new schedule applies to later loops only -------------------------------------------------------------------------------
set role service_role;
select public.set_fee_schedule(0.20, 0.25, 'SYNTHETIC pilot B') as new_schedule \gset
reset role;
select t.assert((public.current_fee_schedule()->>'fee_rate')::numeric = 0.20, 'the newest schedule becomes current');
select t.as_user('fee-sender');
select public.propose_loop('40000000-0000-0000-0000-0000000000b2', '40000000-0000-0000-0000-0000000000a1');
select public.propose_loop('40000000-0000-0000-0000-0000000000b3', '40000000-0000-0000-0000-0000000000a1');
select public.accept_loop('40000000-0000-0000-0000-0000000000b2');
select public.accept_loop('40000000-0000-0000-0000-0000000000b3');
select t.as_user('fee-driver');
select public.accept_loop('40000000-0000-0000-0000-0000000000b2');
select public.accept_loop('40000000-0000-0000-0000-0000000000b3');
select t.assert((select fee_rate = 0.15 from public.platform_fees where request_id = '40000000-0000-0000-0000-0000000000b1'), 'an already agreed loop keeps its original schedule');
select t.assert((select fee_rate = 0.20 and sender_share = 0.25 and schedule_id = :'new_schedule'::uuid and sender_fee_usd = round(fee_usd * 0.25, 2) from public.platform_fees where request_id = '40000000-0000-0000-0000-0000000000b3'), 'a later loop uses the new schedule and split');

-- 4. Loops accepted before fees existed are grandfathered ---------------------------------------------------------------------
reset role;
alter table public.delivery_requests disable trigger delivery_requests_platform_fee;
select t.as_user('fee-sender');
select public.propose_loop('40000000-0000-0000-0000-0000000000b4', '40000000-0000-0000-0000-0000000000a1');
select public.accept_loop('40000000-0000-0000-0000-0000000000b4');
select t.as_user('fee-driver');
select public.accept_loop('40000000-0000-0000-0000-0000000000b4');
reset role;
alter table public.delivery_requests enable trigger delivery_requests_platform_fee;
select t.assert((select count(*) from public.platform_fees where request_id = '40000000-0000-0000-0000-0000000000b4') = 0, 'a loop accepted without the trigger has no fee record');

-- 5. Cancellation voids, delivery earns ---------------------------------------------------------------------------------------
select t.as_user('fee-sender');
select public.cancel_loop('40000000-0000-0000-0000-0000000000b2', 'SYNTHETIC cancellation');
select t.assert((select state = 'void' and settled_at is not null from public.platform_fees where request_id = '40000000-0000-0000-0000-0000000000b2'), 'cancelling voids the quoted fee');
select t.as_user('fee-driver');
select public.record_handoff('40000000-0000-0000-0000-0000000000b1', 'pickup', 'handoffs/40000000-0000-0000-0000-0000000000b1/pickup-a.png');
select public.record_handoff('40000000-0000-0000-0000-0000000000b1', 'delivery', 'handoffs/40000000-0000-0000-0000-0000000000b1/delivery-a.png');
select public.record_handoff('40000000-0000-0000-0000-0000000000b4', 'pickup', 'handoffs/40000000-0000-0000-0000-0000000000b4/pickup-a.png');
select public.record_handoff('40000000-0000-0000-0000-0000000000b4', 'delivery', 'handoffs/40000000-0000-0000-0000-0000000000b4/delivery-a.png');
select t.assert((select state = 'earned' and settled_at is not null from public.platform_fees where request_id = '40000000-0000-0000-0000-0000000000b1'), 'delivery earns the fee');
select t.assert((select count(*) from public.platform_fees where state = 'earned') = 1, 'the grandfathered loop earns no fee');

-- 6. Statements ---------------------------------------------------------------------------------------------------------------
select t.as_user('fee-sender');
select public.preview_statement(current_date) as s \gset
select t.assert((:'s'::jsonb->'totals'->>'loops')::int = 2 and (:'s'::jsonb->'totals'->>'sender_loops')::int = 2 and (:'s'::jsonb->'totals'->>'driver_loops')::int = 0, 'the sender statement lists both delivered loops');
select t.assert((select count(*) from jsonb_array_elements(:'s'::jsonb->'lines') l where l->>'fee_status' = 'charged') = 1 and (select count(*) from jsonb_array_elements(:'s'::jsonb->'lines') l where l->>'fee_status' = 'none' and (l->>'platform_fee_usd')::numeric = 0) = 1, 'one charged line and one grandfathered line with no fee');
select t.assert((select (l->>'settlement_usd')::numeric = (l->>'agreed_price_usd')::numeric + (l->>'platform_fee_usd')::numeric from jsonb_array_elements(:'s'::jsonb->'lines') l where l->>'fee_status' = 'charged'), 'the sender settles the agreed price plus its fee share');
select t.assert((select (l->>'net_benefit_usd')::numeric = (l->>'benchmark_usd')::numeric - (l->>'settlement_usd')::numeric and (l->>'net_benefit_usd')::numeric > 0 from jsonb_array_elements(:'s'::jsonb->'lines') l where l->>'fee_status' = 'charged'), 'the sender is still better off than the courier benchmark after the fee');
select t.assert((:'s'::jsonb->'totals'->>'platform_fees_usd')::numeric = (select sender_fee_usd from public.platform_fees where request_id = '40000000-0000-0000-0000-0000000000b1') and (:'s'::jsonb->'totals'->>'payable_usd')::numeric = (select sum((l->>'settlement_usd')::numeric) from jsonb_array_elements(:'s'::jsonb->'lines') l), 'totals match the lines');
select t.assert(jsonb_array_length(:'s'::jsonb->'fee_schedules') = 1 and :'s'::jsonb::text !~* 'fee-driver|SYNTHETIC fee driver|b1|handling|latitude', 'the statement names no counterparty, notes or coordinates');
select t.assert(:'s'::jsonb->>'business_name' = 'SYNTHETIC fee sender' and (:'s'::jsonb->>'final')::boolean = false, 'the current month is marked as not final');
select t.assert(t.raises($$select public.preview_statement(current_date + 40)$$, 'period_in_future'), 'future periods are refused');
select t.assert((public.preview_statement((current_date - interval '2 months')::date)->'totals'->>'loops')::int = 0, 'an earlier month with no deliveries is empty');
select t.as_user('fee-driver');
select public.preview_statement(current_date) as d \gset
select t.assert((:'d'::jsonb->'totals'->>'driver_loops')::int = 2 and (:'d'::jsonb->'totals'->>'receivable_usd')::numeric = (select sum((l->>'settlement_usd')::numeric) from jsonb_array_elements(:'d'::jsonb->'lines') l), 'the driver statement shows what it receives');
select t.assert((select (l->>'settlement_usd')::numeric = (l->>'agreed_price_usd')::numeric - (l->>'platform_fee_usd')::numeric and (l->>'net_benefit_usd')::numeric > 0 from jsonb_array_elements(:'d'::jsonb->'lines') l where l->>'fee_status' = 'charged'), 'the driver receives the agreed price minus its fee share and still profits');
select t.as_user('fee-rival');
select t.assert((public.preview_statement(current_date)->'totals'->>'loops')::int = 0, 'a rival sees no one else''s deliveries');
select t.assert(t.raises($$select public.issue_statement(current_date)$$, 'no_activity_in_period'), 'a business with no activity cannot issue an empty statement');

-- 7. Issued statements are numbered, idempotent and immutable -------------------------------------------------------------------
select t.as_user('fee-sender');
select public.issue_statement(current_date) as i1 \gset
select t.assert((:'i1'::jsonb->>'created')::boolean and (:'i1'::jsonb->>'revision')::int = 1 and :'i1'::jsonb->>'number' ~ '^BHL-[0-9]{6}-[0-9A-F]{6}-R1$', 'issuing creates numbered revision 1');
select public.issue_statement(current_date) as i2 \gset
select t.assert(:'i2'::jsonb->>'id' = :'i1'::jsonb->>'id' and not (:'i2'::jsonb->>'created')::boolean, 'issuing identical content again returns the same statement');
select t.assert(t.raises($$update public.statements set snapshot = '{}'$$, 'permission denied'), 'issued statements cannot be edited');
select t.assert(t.raises($$delete from public.statements$$, 'permission denied'), 'issued statements cannot be deleted');
select t.assert(t.raises($$insert into public.statements(business_id, period_start, revision, number, snapshot, content_hash) values ('fee-sender', current_date, 9, 'FORGED', '{}', 'x')$$, 'permission denied'), 'statements cannot be forged directly');
select t.as_user('fee-driver');
select public.record_handoff('40000000-0000-0000-0000-0000000000b3', 'pickup', 'handoffs/40000000-0000-0000-0000-0000000000b3/pickup-a.png');
select public.record_handoff('40000000-0000-0000-0000-0000000000b3', 'delivery', 'handoffs/40000000-0000-0000-0000-0000000000b3/delivery-a.png');
select t.as_user('fee-sender');
select public.issue_statement(current_date) as i3 \gset
select t.assert((:'i3'::jsonb->>'created')::boolean and (:'i3'::jsonb->>'revision')::int = 2 and :'i3'::jsonb->>'number' ~ '-R2$' and (:'i3'::jsonb->'snapshot'->'totals'->>'loops')::int = 3, 'a later delivery in the month produces revision 2');
select t.assert((select count(*) from public.statements) = 2 and (select snapshot = (:'i1'::jsonb->'snapshot') from public.statements where revision = 1), 'revision 1 is preserved unchanged');
select t.assert(jsonb_array_length(:'i3'::jsonb->'snapshot'->'fee_schedules') = 2, 'the statement lists both fee schedules that applied');
select t.as_user('fee-rival');
select t.assert((select count(*) from public.statements) = 0, 'rivals cannot read other businesses'' statements');
reset role;
rollback;

drop schema t cascade;
select 'ALL FEE SQL TESTS PASSED' as result;
