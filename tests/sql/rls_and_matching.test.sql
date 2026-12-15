-- RLS + matching behaviour tests. Run against Postgres 17 with PostGIS + pgvector via scripts/test-sql.ps1.
-- Every assertion raises on failure; psql runs with ON_ERROR_STOP so any failure exits non-zero.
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

-- true when the statement raises an error whose message contains `needle`
create function t.raises(stmt text, needle text) returns boolean language plpgsql as $$
begin execute stmt; return false;
exception when others then return position(needle in sqlerrm) > 0; end $$;

grant execute on all functions in schema t to public;

-- fixtures (superuser, bypasses RLS) -----------------------------------------------------------
insert into public.producer_profiles (user_id, business_name, vehicle_type) values
  ('sender', 'Hearth Sourdough', 'ambient_van'),
  ('driver', 'Roast Lab Coffee', 'ambient_van'),
  ('rival',  'Petal & Stem Florist', 'chilled_van');

-- the driver's empty return leg runs west -> east
insert into public.return_legs (id, owner_id, route, max_detour_meters, capacity_kg, cargo_profile, depart_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'driver',
   'SRID=4326;LINESTRING(-122.690 45.505, -122.650 45.508, -122.610 45.512)',
   800, 100, '[0.3,0.6,0.6,0.6,0.3,0.2,0.5,0.4]', now() + interval '1 hour');

insert into public.delivery_requests (id, owner_id, pickup, dropoff, payload_kg, handling_note, cargo_profile) values
  -- forward along the leg: must match
  ('00000000-0000-0000-0000-0000000000b1', 'sender',
   'SRID=4326;POINT(-122.680 45.5055)', 'SRID=4326;POINT(-122.620 45.5112)', 18,
   'Upright, nut-free', '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]'),
  -- reversed direction: backtracking, must be rejected
  ('00000000-0000-0000-0000-0000000000b2', 'sender',
   'SRID=4326;POINT(-122.620 45.5112)', 'SRID=4326;POINT(-122.680 45.5055)', 10,
   'Upright', '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]'),
  -- needs deep chill, the van is ambient: cargo-safety block
  ('00000000-0000-0000-0000-0000000000b3', 'sender',
   'SRID=4326;POINT(-122.680 45.5055)', 'SRID=4326;POINT(-122.620 45.5112)', 5,
   'Needs deep chill', '[1,0.6,0.6,0.4,0.1,0.8,0.6,0.8]');

select t.assert((select zone_from from public.delivery_requests where id = '00000000-0000-0000-0000-0000000000b1') is not null, 'zone_from filled by trigger');

-- 1. Matching: corridor + direction + cargo ---------------------------------------------------
select t.as_user('sender');
select t.assert((select count(*) from public.find_matches_for_request('00000000-0000-0000-0000-0000000000b1')) = 1, 'forward request matches the leg');
select t.assert((select count(*) from public.find_matches_for_request('00000000-0000-0000-0000-0000000000b2')) = 0, 'backtracking request is rejected');
select t.assert((select count(*) from public.find_matches_for_request('00000000-0000-0000-0000-0000000000b3')) = 0, 'cargo needing chill is blocked on an ambient van');
select t.assert((select sender_saves from public.find_matches_for_request('00000000-0000-0000-0000-0000000000b1')) > 0, 'sender saves vs a courier');

select t.as_user('rival');
select t.assert(t.raises($$select * from public.find_matches_for_request('00000000-0000-0000-0000-0000000000b1')$$, 'request_not_found'), 'rival cannot run matching on my request');

-- 2. Blind competitor privacy -----------------------------------------------------------------
select t.assert((select count(*) from public.delivery_requests) = 0, 'rival reads zero exact request rows');
select t.assert((select count(*) from public.request_board()) = 3, 'rival sees the zone-only board');
select t.assert((select count(*) from public.return_legs) = 0, 'rival cannot read anyone''s route');

select t.as_user(null);
select t.assert(t.raises($$select * from public.request_board()$$, 'permission denied'), 'signed-out visitors cannot call the board');
select t.assert(t.raises($$select * from public.delivery_requests$$, 'permission denied'), 'signed-out visitors cannot read requests');

select t.as_user('driver');
select t.assert((select count(*) from public.delivery_requests) = 0, 'driver cannot see sender rows before a match');

-- 3. Handshake --------------------------------------------------------------------------------
select t.as_user('rival');
select t.assert(t.raises($$select public.propose_loop('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1')$$, 'request_not_available'), 'rival cannot propose on my request');

select t.as_user('sender');
select public.propose_loop('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1');
select t.assert(t.raises($$select public.propose_loop('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000a1')$$, 'leg_not_compatible'), 'incompatible leg cannot be proposed');

select t.as_user('driver');
select t.assert((select count(*) from public.my_incoming_proposals()) = 1, 'driver sees the proposal as zones + money only');
select t.assert((select count(*) from public.delivery_requests) = 0, 'driver still cannot read the exact row after a proposal');
select t.assert(public.accept_loop('00000000-0000-0000-0000-0000000000b1') = 'proposed', 'one-sided accept stays proposed');
select t.assert((select count(*) from public.delivery_requests) = 0, 'driver stays locked until the sender also accepts');

select t.as_user('rival');
select t.assert(t.raises($$select public.accept_loop('00000000-0000-0000-0000-0000000000b1')$$, 'not_a_party'), 'rival cannot accept');

select t.as_user('sender');
select t.assert(public.accept_loop('00000000-0000-0000-0000-0000000000b1') = 'accepted_by_both', 'mutual accept completes the handshake');

select t.as_user('driver');
select t.assert((select count(*) from public.delivery_requests) = 1, 'matched driver now reads exact addresses (RLS unlocked)');

select t.as_user('rival');
select t.assert((select count(*) from public.delivery_requests) = 0, 'rival still sees nothing after the handshake');

-- 4. Clients cannot forge match / handshake / ledger data -----------------------------------------
select t.as_user('sender');
select t.assert(t.raises($$update public.delivery_requests set handshake_status = 'delivered' where id = '00000000-0000-0000-0000-0000000000b1'$$, 'permission denied'), 'cannot self-mark delivered');
select t.assert(t.raises($$insert into public.savings_ledger (business_id, request_id, role, amount_usd) values ('sender', gen_random_uuid(), 'sender', 999)$$, 'permission denied'), 'cannot forge ledger rows');
select t.assert(t.raises($$insert into public.delivery_requests (owner_id, pickup, dropoff, payload_kg, handling_note, cargo_profile) values ('rival', 'SRID=4326;POINT(-122.68 45.5)', 'SRID=4326;POINT(-122.62 45.5)', 1, 'x', '[0,0,0,0,0,0,0,0]')$$, 'permission denied'), 'cannot choose another owner (column grant)');
select t.assert(t.raises($$insert into public.delivery_requests (pickup, dropoff, payload_kg, handling_note, cargo_profile) values ('SRID=4326;POINT(-122.68 45.5)', 'SRID=4326;POINT(-122.62 45.5)', 0, 'x', '[0,0,0,0,0,0,0,0]')$$, 'violates check'), 'payload must be positive');

-- 5. Handoff photos + ledger --------------------------------------------------------------------
select t.as_user('driver');
select t.assert(t.raises($$select public.record_handoff('00000000-0000-0000-0000-0000000000b1', 'delivery', 'handoffs/00000000-0000-0000-0000-0000000000b1/delivery-a.jpg')$$, 'pickup_photo_missing'), 'delivery needs a pickup photo first');
select t.assert(t.raises($$select public.record_handoff('00000000-0000-0000-0000-0000000000b1', 'pickup', '../../etc/passwd')$$, 'bad_photo_key'), 'photo key path is validated');
select t.assert(t.raises($$select public.record_handoff('00000000-0000-0000-0000-0000000000b1', null, 'handoffs/00000000-0000-0000-0000-0000000000b1/pickup-a.jpg')$$, 'bad_stage'), 'null handoff stage is rejected');
select t.assert(t.raises($$select public.record_handoff('00000000-0000-0000-0000-0000000000b1', 'pickup', 'handoffs/00000000-0000-0000-0000-0000000000b1/delivery-a.jpg')$$, 'bad_photo_key'), 'photo stage must match its key');
select public.record_handoff('00000000-0000-0000-0000-0000000000b1', 'pickup', 'handoffs/00000000-0000-0000-0000-0000000000b1/pickup-a.jpg');
select t.assert(public.record_handoff('00000000-0000-0000-0000-0000000000b1', 'pickup', 'handoffs/00000000-0000-0000-0000-0000000000b1/pickup-a.jpg') = 'accepted_by_both', 'same pickup retry succeeds idempotently');
select t.assert(public.record_handoff('00000000-0000-0000-0000-0000000000b1', 'delivery', 'handoffs/00000000-0000-0000-0000-0000000000b1/delivery-a.jpg') = 'delivered', 'delivery closes the loop');
select t.assert(public.record_handoff('00000000-0000-0000-0000-0000000000b1', 'delivery', 'handoffs/00000000-0000-0000-0000-0000000000b1/delivery-a.jpg') = 'delivered', 'same delivery retry succeeds idempotently');
select t.assert((select earned_usd from public.monthly_savings) > 0 and (select saved_usd from public.monthly_savings) = 0, 'driver ledger credited');

select t.as_user('sender');
select t.assert((select saved_usd from public.monthly_savings) > 0, 'sender ledger credited');
select t.as_user('rival');
select t.assert((select count(*) from public.monthly_savings) = 0, 'rival sees no ledger rows');

select t.as_user('driver');
select t.assert(t.raises($$select public.record_handoff('00000000-0000-0000-0000-0000000000b1', 'delivery', 'handoffs/00000000-0000-0000-0000-0000000000b1/delivery-retry.jpg')$$, 'handoff_already_recorded'), 'different delivery evidence cannot overwrite completion');
select t.assert(t.raises($$select public.record_handoff('00000000-0000-0000-0000-0000000000b1', 'pickup', 'handoffs/00000000-0000-0000-0000-0000000000b1/pickup-retry.jpg')$$, 'handoff_already_recorded'), 'different pickup evidence cannot overwrite completion');
select t.assert((select handoff_pickup_key = 'handoffs/00000000-0000-0000-0000-0000000000b1/pickup-a.jpg'
                    and handoff_dropoff_key = 'handoffs/00000000-0000-0000-0000-0000000000b1/delivery-a.jpg'
                    and handshake_status = 'delivered'
                from public.delivery_requests where id = '00000000-0000-0000-0000-0000000000b1'),
                'rejected retries preserve handoff evidence and delivered state');

reset role;
select t.assert((select count(*) from public.savings_ledger where request_id = '00000000-0000-0000-0000-0000000000b1') = 2,
                'rejected retries leave exactly two party credits');
update public.return_legs set depart_at = now() - interval '1 day' where id = '00000000-0000-0000-0000-0000000000a1';

-- 6. Nightly jobs (the Lambda's service_role entry points) ---------------------------------------
insert into public.return_legs (id, owner_id, route, max_detour_meters, capacity_kg, cargo_profile, depart_at) values
  -- departs tomorrow: eligible for proposals
  ('00000000-0000-0000-0000-0000000000a2', 'driver',
   'SRID=4326;LINESTRING(-122.690 45.505, -122.650 45.508, -122.610 45.512)',
   800, 100, '[0.3,0.6,0.6,0.6,0.3,0.2,0.5,0.4]', now() + interval '1 day'),
  -- already left yesterday: must be retired
  ('00000000-0000-0000-0000-0000000000a3', 'driver',
   'SRID=4326;LINESTRING(-122.690 45.505, -122.650 45.508, -122.610 45.512)',
   800, 100, '[0.3,0.6,0.6,0.6,0.3,0.2,0.5,0.4]', now() - interval '1 day');

insert into public.delivery_requests (id, owner_id, pickup, dropoff, payload_kg, handling_note, cargo_profile) values
  ('00000000-0000-0000-0000-0000000000c1', 'sender', 'SRID=4326;POINT(-122.680 45.5055)', 'SRID=4326;POINT(-122.620 45.5112)', 18,
   'Upright, nut-free', '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]'),
  ('00000000-0000-0000-0000-0000000000c2', 'sender', 'SRID=4326;POINT(-122.620 45.5112)', 'SRID=4326;POINT(-122.680 45.5055)', 10,
   'Backtracking', '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]'),
  ('00000000-0000-0000-0000-0000000000c3', 'sender', 'SRID=4326;POINT(-122.680 45.5055)', 'SRID=4326;POINT(-122.620 45.5112)', 5,
   'Needs deep chill', '[1,0.6,0.6,0.4,0.1,0.8,0.6,0.8]');

select t.as_user('sender');
select t.assert(t.raises($$select public.rematch_open_requests()$$, 'permission denied'), 'a signed-in business cannot run the nightly re-match');
select t.assert(t.raises($$select public.refresh_ledger_rollups()$$, 'permission denied'), 'a signed-in business cannot rebuild rollups');
select t.as_user(null);
select t.assert(t.raises($$select public.rematch_open_requests()$$, 'permission denied'), 'anonymous visitors cannot run the nightly re-match');
select t.assert(t.raises($$select public.refresh_ledger_rollups()$$, 'permission denied'), 'anonymous visitors cannot rebuild rollups');

reset role;
set role service_role;
create temp table nightly as select public.rematch_open_requests() as j;
select t.assert((select (j->>'loops_proposed')::int from nightly) = 1, 'exactly one safe request is proposed');
select t.assert((select (j->>'requests_considered')::int from nightly) = 5, 'every waiting request is considered (two from earlier sections plus three new)');
select t.assert((select (j->>'legs_closed')::int from nightly) = 2, 'departed legs are retired');
select t.assert((select (public.rematch_open_requests()->>'loops_proposed')::int) = 0, 're-running proposes nothing new (idempotent)');
reset role;

select t.assert((select handshake_status from public.delivery_requests where id = '00000000-0000-0000-0000-0000000000c1') = 'proposed'
            and (select matched_leg_id from public.delivery_requests where id = '00000000-0000-0000-0000-0000000000c1') = '00000000-0000-0000-0000-0000000000a2',
                'forward request is proposed onto the leg that has not left');
select t.assert((select not sender_accepted and not driver_accepted from public.delivery_requests where id = '00000000-0000-0000-0000-0000000000c1'),
                'nightly proposals still need both businesses to accept');
select t.assert((select count(*) from public.delivery_requests where id in ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000c3') and handshake_status = 'pending' and matched_leg_id is null) = 2,
                'backtracking and cargo-unsafe requests stay unmatched');
select t.assert((select status from public.return_legs where id = '00000000-0000-0000-0000-0000000000a3') = 'closed', 'the departed leg is closed');
select t.assert((select status from public.return_legs where id = '00000000-0000-0000-0000-0000000000a2') = 'open', 'the upcoming leg stays open');

select t.as_user('driver');
select t.assert((select count(*) from public.my_incoming_proposals()) = 1, 'driver sees the nightly proposal as zones and money only');
select t.assert((select count(*) from public.delivery_requests where id = '00000000-0000-0000-0000-0000000000c1') = 0, 'a nightly proposal does not unlock exact addresses');
select t.as_user('rival');
select t.assert((select count(*) from public.delivery_requests) = 0, 'rival is unaffected by nightly proposals');

reset role;
set role service_role;
select public.refresh_ledger_rollups();
select public.refresh_ledger_rollups();
reset role;
select t.assert((select count(*) from public.ledger_rollups) = 2, 'rollups hold one row per business and month, and are idempotent');
select t.assert((select co2_kg from public.ledger_rollups where business_id = 'sender') > 0, 'sender rollup carries the CO2 avoided');

select t.as_user('sender');
select t.assert((select count(*) from public.ledger_rollups) = 1, 'a business reads only its own rollup');
select t.as_user(null);
select t.assert((select count(*) from public.network_impact) = 0, 'network totals stay hidden below three businesses');

reset role;
insert into public.savings_ledger (business_id, request_id, role, amount_usd, empty_km_cut, co2_kg)
values ('rival', gen_random_uuid(), 'sender', 5, 0, 1);
set role service_role;
select public.refresh_ledger_rollups();
reset role;
select t.as_user(null);
select t.assert((select count(*) from public.network_impact where businesses = 3) = 1, 'network totals appear once three businesses contribute');
select t.assert(t.raises($$select * from public.ledger_rollups$$, 'permission denied'), 'anonymous visitors cannot read per-business rollups');

reset role;

-- 7. Sequential reservation boundaries; these fixtures must not affect nightly counts above.
begin;
insert into public.delivery_requests (id, owner_id, pickup, dropoff, payload_kg, handling_note, cargo_profile)
select s.id::uuid, r.owner_id,
       case when s.kind = 'outside' then 'SRID=4326;POINT(-123.680 45.5055)'::geography else r.pickup end,
       r.dropoff, s.payload_kg, s.kind,
       case when s.kind = 'odour' then '[0,0.6,0.6,0.4,0.6,0,0.6,0.8]'::vector else r.cargo_profile end
from public.delivery_requests r
cross join (values
  ('00000000-0000-0000-0000-0000000000d1', 82.0, 'exact capacity'),
  ('00000000-0000-0000-0000-0000000000d2', 82.1, 'over capacity'),
  ('00000000-0000-0000-0000-0000000000d3', 0.1, 'stale candidate'),
  ('00000000-0000-0000-0000-0000000000d4', 1.0, 'odour'),
  ('00000000-0000-0000-0000-0000000000d5', 1.0, 'outside')
) s(id, payload_kg, kind)
where r.id = '00000000-0000-0000-0000-0000000000c1';

select t.as_user('sender');
select t.assert(t.raises($$select private.reserve_loop('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000a2', 'sender')$$, 'permission denied'), 'clients cannot invoke the internal reservation helper');
reset role;
update public.return_legs set depart_at = now() - interval '1 minute' where id = '00000000-0000-0000-0000-0000000000a2';
select t.as_user('sender');
select t.assert((select count(*) from public.find_matches_for_request('00000000-0000-0000-0000-0000000000d1')) = 0, 'departed leg is hidden even before nightly retirement');
select t.assert(t.raises($$select public.propose_loop('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000a2')$$, 'leg_not_compatible'), 'departed leg cannot be booked');
reset role;
update public.return_legs set depart_at = now() + interval '1 day' where id = '00000000-0000-0000-0000-0000000000a2';
select t.as_user('sender');
select t.assert((select count(*) from public.find_matches_for_request('00000000-0000-0000-0000-0000000000d1')) = 1, 'exactly the remaining 82 kg matches');
select t.assert((select count(*) from public.find_matches_for_request('00000000-0000-0000-0000-0000000000d2')) = 0, '0.1 kg above remaining capacity is rejected');
select t.assert((select count(*) from public.find_matches_for_request('00000000-0000-0000-0000-0000000000d3')) = 1, 'small request is initially feasible');
select t.assert((select count(*) from public.find_matches_for_request('00000000-0000-0000-0000-0000000000d4')) = 0, 'van-compatible odour cargo conflicts with an already pooled absorbing cargo');
select t.assert((select count(*) from public.find_matches_for_request('00000000-0000-0000-0000-0000000000d5')) = 0, 'pickup outside the route corridor is rejected');
select public.propose_loop('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000a2');
select t.assert((select count(*) from public.find_matches_for_request('00000000-0000-0000-0000-0000000000d3')) = 0, 'proposal reserves all remaining capacity');
select t.assert(t.raises($$select public.propose_loop('00000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-0000000000a2')$$, 'leg_not_compatible'), 'stale match cannot be proposed after capacity is reserved');
select t.assert((select matched_leg_id is null and handshake_status = 'pending'
                from public.delivery_requests where id = '00000000-0000-0000-0000-0000000000d3'),
                'rejected stale proposal leaves the request unchanged');
reset role;
rollback;

-- 8. Research evidence is owner-only and cannot rewrite the original hypothesis/gate.
begin;
select t.as_user('sender');
insert into public.validation_experiments (hypothesis, metric, kind, min_sample, target_rate)
values ('Validation test', 'Verified recurring problem / eligible businesses in one week', 'interviews', 10, 50);
select t.assert((select count(*) from public.validation_experiments) = 1, 'researcher sees own experiment');
select t.assert(t.raises($$update public.validation_experiments set target_rate = 0$$, 'permission denied'), 'experiment gate cannot be rewritten');
select t.assert(t.raises($$update public.validation_experiments set successes = 2, observations = 1, evidence_note = 'test reference'$$, 'violates check'), 'successes cannot exceed observations');
select t.assert(t.raises($$update public.validation_experiments set observations = 10, successes = 5$$, 'violates check'), 'observations require a source reference');
update public.validation_experiments set observations = 10, successes = 5, evidence_note = 'ANONYMOUS-TEST-01', evidence_level = 2, decision = 'continue';
select t.assert((select observations = 10 and successes = 5 from public.validation_experiments), 'valid research evidence persists');
select t.as_user('rival');
select t.assert((select count(*) from public.validation_experiments) = 0, 'other accounts cannot read research evidence');
with changed as (update public.validation_experiments set decision = 'stop' returning id)
select t.assert(count(*) = 0, 'other accounts cannot modify research decisions') from changed;
select t.as_user(null);
select t.assert(t.raises($$select * from public.validation_experiments$$, 'permission denied'), 'anonymous research access is blocked');
reset role;
rollback;

drop schema t cascade;
select 'ALL SQL TESTS PASSED' as result;
