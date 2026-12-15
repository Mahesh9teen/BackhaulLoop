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
select public.accept_loop('00000000-0000-0000-0000-0000000000d1');
select t.as_user('driver');
select public.accept_loop('00000000-0000-0000-0000-0000000000d1');
select public.log_delivery_exception('00000000-0000-0000-0000-0000000000d1', 'delay', 'SYNTHETIC delay');
select t.assert((select count(*) from public.delivery_exceptions) = 1, 'driver sees shared exception');
select t.as_user('sender');
select t.assert((select count(*) from public.delivery_exceptions) = 1, 'sender sees shared exception');
select public.resolve_delivery_exception((select id from public.delivery_exceptions limit 1), 'SYNTHETIC resolved');
select t.assert((select resolved_at is not null and resolution = 'SYNTHETIC resolved' from public.delivery_exceptions), 'exception resolution persists');
select t.as_user('rival');
select t.assert((select count(*) from public.delivery_exceptions) = 0, 'rival cannot read delivery exceptions');
select t.assert(t.raises($$select public.cancel_loop('00000000-0000-0000-0000-0000000000d1', 'not my loop')$$, 'not_a_party'), 'rival cannot cancel a reservation');
select t.as_user('driver');
select t.assert(public.cancel_loop('00000000-0000-0000-0000-0000000000d1', 'SYNTHETIC cancellation') = 'cancelled', 'driver cancels before pickup');
select t.assert(public.cancel_loop('00000000-0000-0000-0000-0000000000d1', 'duplicate') = 'cancelled', 'cancellation retry is idempotent');
select t.as_user('sender');
select t.assert((select matched_leg_id is null and cancelled_leg_id = '00000000-0000-0000-0000-0000000000a2'
                and cancellation_reason = 'SYNTHETIC cancellation'
                from public.delivery_requests where id = '00000000-0000-0000-0000-0000000000d1'), 'cancellation releases capacity and preserves original audit details');
select t.assert((select count(*) from public.find_matches_for_request('00000000-0000-0000-0000-0000000000d3')) = 1, 'released capacity is available to another request');
select t.assert((select count(*) from public.request_board() where id = '00000000-0000-0000-0000-0000000000d1') = 0, 'cancelled request is not advertised');
select t.assert(t.raises($$select public.propose_loop('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000a2')$$, 'request_not_available'), 'cancelled request cannot be reproposed');
select t.assert(t.raises($$select public.cancel_loop('00000000-0000-0000-0000-0000000000b1', 'already delivered')$$, 'cancellation_not_allowed'), 'delivered loop cannot be cancelled');
select public.accept_loop('00000000-0000-0000-0000-0000000000c1');
select t.as_user('driver');
select public.accept_loop('00000000-0000-0000-0000-0000000000c1');
select public.record_handoff('00000000-0000-0000-0000-0000000000c1', 'pickup', 'handoffs/00000000-0000-0000-0000-0000000000c1/pickup-test.png');
select t.assert(t.raises($$select public.cancel_loop('00000000-0000-0000-0000-0000000000c1', 'already collected')$$, 'cancellation_not_allowed'), 'collected cargo cannot be cancelled to free occupied capacity');
select public.save_route_template('00000000-0000-0000-0000-0000000000a2', 'SYNTHETIC template');
select t.assert((select count(*) from public.route_templates) = 1, 'owner sees saved route template');
select t.assert(public.post_route_template((select id from public.route_templates limit 1), now() + interval '1 day') is not null, 'saved route posts with a new departure');
select t.assert(t.raises($$select public.post_route_template((select id from public.route_templates limit 1), now() - interval '1 day')$$, 'departure_must_be_future'), 'template cannot post an expired trip');
select t.as_user('rival');
select t.assert((select count(*) from public.route_templates) = 0, 'rival cannot read saved routes');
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
select t.assert((select count(*) from public.validation_history) = 2, 'initial and updated research snapshots are preserved');
select t.assert((select snapshot->>'observations' from public.validation_history order by revision limit 1) = '0', 'history retains original zero-observation state');
select t.assert(t.raises($$delete from public.validation_history$$, 'permission denied'), 'research history cannot be deleted by the client');
select t.as_user('rival');
select t.assert((select count(*) from public.validation_experiments) = 0, 'other accounts cannot read research evidence');
select t.assert((select count(*) from public.validation_history) = 0, 'other accounts cannot read research history');
with changed as (update public.validation_experiments set decision = 'stop' returning id)
select t.assert(count(*) = 0, 'other accounts cannot modify research decisions') from changed;
select t.as_user(null);
select t.assert(t.raises($$select * from public.validation_experiments$$, 'permission denied'), 'anonymous research access is blocked');
reset role;
rollback;

-- 9. Explainable scheduling, cooperative privacy and recorded pilot evidence.
begin;
select t.as_user('sender');
select t.assert(t.raises($$select public.match_diagnostics_for_request('00000000-0000-0000-0000-0000000000b1')$$, 'request_not_found'), 'diagnostics require an owned pending request');
select t.assert(t.raises($$insert into public.delivery_requests(pickup,dropoff,payload_kg,handling_note,cargo_profile,pickup_window_start) values ('SRID=4326;POINT(-122.680 45.5055)','SRID=4326;POINT(-122.620 45.5112)',1,'test','[0,0,0,0,0,0,0,0]',now())$$, 'violates check'), 'pickup windows require both bounds');
reset role;
insert into public.delivery_requests(id,owner_id,pickup,dropoff,payload_kg,handling_note,cargo_profile,pickup_window_start,pickup_window_end,delivery_due_at)
values ('00000000-0000-0000-0000-0000000000f1','sender','SRID=4326;POINT(-122.680 45.5055)','SRID=4326;POINT(-122.620 45.5112)',1,'scheduled test','[0,0,0,0,0,0,0,0]',now()+interval '2 days',now()+interval '2 days 1 hour',now()+interval '2 days 2 hours');
select t.as_user('sender');
select t.assert((public.match_diagnostics_for_request('00000000-0000-0000-0000-0000000000f1')->'matches'->0->>'estimated_pickup_at')::timestamptz = now()+interval '2 days', 'early arrival waits for pickup opening');
reset role;
update public.delivery_requests set pickup_window_start=now()+interval '1 minute',pickup_window_end=now()+interval '2 minutes',delivery_due_at=now()+interval '3 minutes' where id='00000000-0000-0000-0000-0000000000f1';
select t.as_user('sender');
select t.assert(jsonb_array_length(public.match_diagnostics_for_request('00000000-0000-0000-0000-0000000000f1')->'matches')=0, 'missed estimated windows reject all proposals');
select t.assert(public.match_diagnostics_for_request('00000000-0000-0000-0000-0000000000f1')->'rejections' @> '[{"reason":"pickup_window"}]', 'diagnostics explain pickup rejection');
select t.assert(public.match_diagnostics_for_request('00000000-0000-0000-0000-0000000000f1')->'rejections' @> '[{"reason":"delivery_deadline"}]', 'diagnostics explain deadline rejection');
select t.assert(t.raises($$select public.propose_loop('00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-0000000000a2')$$,'leg_not_compatible'), 'booking enforces the same timing checks');
select public.create_cooperative('SYNTHETIC cooperative') as coop_id \gset
select public.create_cooperative_invite(:'coop_id') as invite \gset
reset role;
insert into public.cooperative_invites(token_hash,cooperative_id,expires_at)
  values(encode(sha256(convert_to(repeat('00000000-0000-0000-0000-000000000001',2),'UTF8')),'hex'),:'coop_id',now()-interval '1 minute');
select t.as_user('rival');
select t.assert(t.raises(format('select public.join_cooperative(%L)',repeat('00000000-0000-0000-0000-000000000001',2)),'invalid_invitation'), 'expired invitations cannot grant membership');
select t.as_user('driver');
select t.assert((select count(*) from public.cooperatives)=0, 'nonmembers cannot discover a cooperative');
select public.join_cooperative(:'invite');
select t.assert((select count(*) from public.cooperatives)=1, 'a valid invitation grants membership');
select t.assert(t.raises(format('select public.join_cooperative(%L)', :'invite'),'invalid_invitation'), 'invitation cannot be replayed');
select t.assert(t.raises(format('select public.create_cooperative_invite(%L)', :'coop_id'),'cooperative_owner_required'), 'members cannot mint owner invitations');
select t.assert(t.raises($$select * from public.cooperative_invites$$,'permission denied'), 'invitation hashes are not readable by members');
reset role;
insert into public.delivery_requests(id,owner_id,pickup,dropoff,payload_kg,handling_note,cargo_profile)
  select '00000000-0000-0000-0000-0000000000f2',owner_id,pickup,dropoff,payload_kg,handling_note,cargo_profile
  from public.delivery_requests where id='00000000-0000-0000-0000-0000000000f1';
update public.return_legs set cooperative_id=:'coop_id' where id='00000000-0000-0000-0000-0000000000a2';
update public.delivery_requests set cooperative_id=:'coop_id',pickup_window_start=null,pickup_window_end=null,delivery_due_at=null where id='00000000-0000-0000-0000-0000000000f1';
select t.as_user('sender');
select t.assert(jsonb_array_length(public.match_diagnostics_for_request('00000000-0000-0000-0000-0000000000f1')->'matches')=1, 'same-cooperative members can match');
select t.assert(not exists(select 1 from public.find_matches_for_request('00000000-0000-0000-0000-0000000000f2') where leg_id='00000000-0000-0000-0000-0000000000a2'), 'private legs do not enter compatible public matching');
reset role;
update public.delivery_requests set pickup_window_start=e.estimated_pickup_at,pickup_window_end=e.estimated_pickup_at,delivery_due_at=e.estimated_delivery_at
  from private.evaluate_legs('00000000-0000-0000-0000-0000000000f1') e
  where delivery_requests.id='00000000-0000-0000-0000-0000000000f1' and e.leg_id='00000000-0000-0000-0000-0000000000a2';
select t.as_user('sender');
select t.assert(jsonb_array_length(public.match_diagnostics_for_request('00000000-0000-0000-0000-0000000000f1')->'matches')=1, 'exact estimated pickup and deadline boundaries remain feasible');
select t.as_user('rival');
select t.assert(not exists(select 1 from public.request_board() where id='00000000-0000-0000-0000-0000000000f1'), 'private requests never appear on an outsider board');
select t.assert(t.raises($$select public.match_diagnostics_for_request('00000000-0000-0000-0000-0000000000f1')$$,'request_not_found'), 'outsiders cannot obtain match diagnostics');
select t.assert(t.raises(format('insert into public.delivery_requests(pickup,dropoff,payload_kg,handling_note,cargo_profile,cooperative_id) values (%L,%L,1,%L,%L,%L)','SRID=4326;POINT(-122.680 45.5055)','SRID=4326;POINT(-122.620 45.5112)','test','[0,0,0,0,0,0,0,0]', :'coop_id'),'cooperative_membership_required'), 'outsiders cannot post into a private cooperative');
select t.as_user('sender');
select public.propose_loop('00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-0000000000a2');
select t.assert((select estimated_pickup_at is not null and estimated_delivery_at is not null from public.delivery_requests where id='00000000-0000-0000-0000-0000000000f1'), 'booking persists timing estimates');
reset role;
-- Admin-only fixture bypass: acceptance must still catch invalid legacy/imported schedules.
alter table public.return_legs disable trigger validate_pooled_departure;
update public.return_legs set depart_at=depart_at+interval '1 hour' where id='00000000-0000-0000-0000-0000000000a2';
alter table public.return_legs enable trigger validate_pooled_departure;
select t.as_user('driver');
select t.assert(t.raises($$select public.accept_loop('00000000-0000-0000-0000-0000000000f1')$$,'leg_not_compatible'), 'changed departure cannot bypass timing at acceptance');
reset role;
alter table public.return_legs disable trigger validate_pooled_departure;
update public.return_legs set depart_at=depart_at-interval '1 hour' where id='00000000-0000-0000-0000-0000000000a2';
alter table public.return_legs enable trigger validate_pooled_departure;
select t.as_user('driver');
select public.save_route_template('00000000-0000-0000-0000-0000000000a2','SYNTHETIC private');
select t.assert((select cooperative_id from public.route_templates where name='SYNTHETIC private')=:'coop_id'::uuid, 'templates preserve their private network');
select public.post_route_template((select id from public.route_templates where name='SYNTHETIC private'),now()+interval '1 day') as private_posted_leg \gset
select t.assert((select cooperative_id from public.return_legs where id=:'private_posted_leg')=:'coop_id'::uuid, 'reused private templates remain private');
reset role;
insert into public.delivery_requests(id,owner_id,pickup,dropoff,payload_kg,handling_note,cargo_profile,cooperative_id)
  select '00000000-0000-0000-0000-0000000000f3',owner_id,pickup,dropoff,payload_kg,handling_note,cargo_profile,cooperative_id
  from public.delivery_requests where id='00000000-0000-0000-0000-0000000000f1';
select t.as_user('sender');
select public.propose_loop('00000000-0000-0000-0000-0000000000f3',:'private_posted_leg');
select public.accept_loop('00000000-0000-0000-0000-0000000000f3');
select t.as_user('driver');
select public.accept_loop('00000000-0000-0000-0000-0000000000f3');
select t.as_user('sender');
select public.remove_cooperative_member(:'coop_id','driver');
select t.as_user('driver');
select t.assert(t.raises($$select public.accept_loop('00000000-0000-0000-0000-0000000000f1')$$,'leg_not_compatible'), 'revoked membership prevents accepting a pending private proposal');
select t.assert((select count(*) from public.cooperatives)=0, 'revocation removes cooperative visibility');
select t.assert(exists(select 1 from public.delivery_requests where id='00000000-0000-0000-0000-0000000000f3'), 'revocation preserves already accepted delivery party access');
select t.assert(public.accept_loop('00000000-0000-0000-0000-0000000000f3')='accepted_by_both', 'accepted delivery retries stay safe after membership revocation');
select t.assert(t.raises($$select public.post_route_template((select id from public.route_templates where name='SYNTHETIC private'),now()+interval '1 day')$$,'cooperative_membership_required'), 'revoked private templates cannot silently post publicly');
select t.as_user('sender');
select t.assert(t.raises($$select public.record_pilot_observation('00000000-0000-0000-0000-0000000000f1','local_courier','invoice',30,20,false,'PILOT-01')$$,'delivered_request_required'), 'pilot observations cannot turn pending work into delivery evidence');
select t.assert(t.raises($$select public.record_pilot_observation('00000000-0000-0000-0000-0000000000b1','local_courier','invoice',30,-1,false,'PILOT-01')$$,'violates check'), 'pilot costs cannot be negative');
select public.record_pilot_observation('00000000-0000-0000-0000-0000000000b1','local_courier','invoice',30,20,false,'PILOT-01');
select t.assert((select count(*) from public.pilot_observations)=1, 'sender records an observation for delivered work');
select t.assert(t.raises($$select public.record_pilot_observation('00000000-0000-0000-0000-0000000000b1','local_courier','invoice',30,20,false,'PILOT-02')$$,'duplicate key'), 'one delivery cannot inflate the pilot sample');
select t.assert(t.raises($$update public.pilot_observations set loop_cost_usd=0$$,'permission denied'), 'recorded observations are immutable');
select t.assert((select on_time is null from public.pilot_observations), 'deliveries without recorded deadlines have unknown reliability');
select t.as_user('driver');
select t.assert(t.raises($$select public.record_pilot_observation('00000000-0000-0000-0000-0000000000b1','local_courier','quote',30,20,false,'PILOT-03')$$,'delivered_request_required'), 'the matched driver cannot forge sender comparisons');
select t.as_user('rival');
select t.assert((select count(*) from public.pilot_observations)=0, 'pilot comparisons remain owner-private');
reset role;
rollback;

-- 10. Whole-route commitments, compartments, delivery plans and verified recipient-code handoffs.
begin;
reset role;
insert into public.return_legs(id,owner_id,route,max_detour_meters,capacity_kg,cargo_profile,depart_at,capacity_m3)
values ('10000000-0000-0000-0000-000000000001','driver','SRID=4326;LINESTRING(-122.690 45.505,-122.650 45.508,-122.610 45.512)',800,100,'[0.3,0.6,0.6,0.6,0.3,0.2,0.5,0.4]',now()+interval '1 day',1);
select t.as_user('driver');
select public.add_cargo_compartment('10000000-0000-0000-0000-000000000001','Bay A','ambient',100,0.8);
select t.assert(t.raises($$select public.add_cargo_compartment('10000000-0000-0000-0000-000000000001','Chilled','chilled',10,0.1)$$,'vehicle_not_chilled'), 'bay declarations cannot upgrade vehicle refrigeration');
reset role;
insert into public.delivery_requests(id,owner_id,pickup,dropoff,payload_kg,handling_note,cargo_profile,volume_m3,handling_minutes,delivery_due_at)
values ('10000000-0000-0000-0000-000000000002','sender','SRID=4326;POINT(-122.680 45.5055)','SRID=4326;POINT(-122.620 45.5112)',10,'SYNTHETIC committed delivery','[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]',0.6,5,now()+interval '1 day 40 minutes'),
('10000000-0000-0000-0000-000000000003','sender','SRID=4326;POINT(-122.670 45.5065)','SRID=4326;POINT(-122.660 45.5075)',10,'SYNTHETIC disruptive pickup','[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]',0.2,30,now()+interval '2 days');
select t.as_user('sender');
select public.propose_loop('10000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001');
select t.assert(public.match_diagnostics_for_request('10000000-0000-0000-0000-000000000003')->'rejections' @> '[{"reason":"pooled_schedule"}]', 'a new pickup cannot break an existing delivery deadline');
select t.assert(t.raises($$select public.propose_loop('10000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001')$$,'leg_not_compatible'), 'booking protects existing pooled commitments');
reset role;
update public.delivery_requests set handling_minutes=0,volume_m3=0.3 where id='10000000-0000-0000-0000-000000000003';
select t.as_user('sender');
select t.assert(public.match_diagnostics_for_request('10000000-0000-0000-0000-000000000003')->'rejections' @> '[{"reason":"compartment"}]', 'compartment volume is checked independently of total van capacity');
reset role;
update public.delivery_requests set volume_m3=null where id='10000000-0000-0000-0000-000000000003';
select t.as_user('sender');
select t.assert(public.match_diagnostics_for_request('10000000-0000-0000-0000-000000000003')->'rejections' @> '[{"reason":"volume_unknown"}]', 'unknown volume is not treated as zero in a configured bay');
reset role;
update public.delivery_requests set volume_m3=0.2 where id='10000000-0000-0000-0000-000000000003';
select t.as_user('sender');
select public.propose_loop('10000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001');
select t.assert((select matched_compartment_id is not null from public.delivery_requests where id='10000000-0000-0000-0000-000000000003'), 'booking stores a compatible compartment assignment');
select t.as_user('driver');
select t.assert(t.raises($$update public.return_legs set depart_at=depart_at+interval '2 hours' where id='10000000-0000-0000-0000-000000000001'$$,'pooled_schedule_conflict'), 'changing departure cannot break committed windows');
select t.assert(jsonb_array_length(public.cargo_manifest('10000000-0000-0000-0000-000000000001')->'stops')=4, 'manifest accounts for every pooled pickup and drop-off');
select t.assert(t.raises($$select public.add_cargo_compartment('10000000-0000-0000-0000-000000000001','Late bay','ambient',10,0.1)$$,'compartments_locked_after_booking'), 'bay setup is frozen while bookings exist');
select public.save_route_template('10000000-0000-0000-0000-000000000001','SYNTHETIC compartment route');
select public.post_route_template((select id from public.route_templates where name='SYNTHETIC compartment route'),now()+interval '2 days') as compartment_route \gset
select t.assert((select capacity_m3 from public.return_legs where id=:'compartment_route')=1, 'route reuse preserves van volume');
select t.assert((select count(*) from public.cargo_compartments where leg_id=:'compartment_route')=1, 'route reuse recreates separate compartments');
select t.as_user('rival');
select t.assert(t.raises($$select public.cargo_manifest('10000000-0000-0000-0000-000000000001')$$,'leg_not_found'), 'outsiders cannot read the cargo manifest');
select t.as_user('sender');
select public.cancel_loop('10000000-0000-0000-0000-000000000002','SYNTHETIC cancellation');
select public.cancel_loop('10000000-0000-0000-0000-000000000003','SYNTHETIC cancellation');
select public.save_delivery_template('10000000-0000-0000-0000-000000000002','SYNTHETIC recurring plan');
select public.post_delivery_template((select id from public.delivery_templates where name='SYNTHETIC recurring plan'),now()+interval '2 days',now()+interval '2 days 1 hour',now()+interval '2 days 2 hours','10000000-0000-0000-0000-000000000010') as planned_request \gset
select t.assert(public.post_delivery_template((select id from public.delivery_templates where name='SYNTHETIC recurring plan'),now()+interval '2 days',now()+interval '2 days 1 hour',now()+interval '2 days 2 hours','10000000-0000-0000-0000-000000000010')=:'planned_request'::uuid, 'delivery plan retries do not create duplicate requests');
select t.assert(t.raises($$select public.post_delivery_template((select id from public.delivery_templates where name='SYNTHETIC recurring plan'),now()+interval '2 days',now()+interval '2 days 1 hour',now()+interval '2 days 3 hours','10000000-0000-0000-0000-000000000010')$$,'post_key_conflict'), 'a posting key cannot be replayed with different arguments');
select t.assert(t.raises($$select public.post_delivery_template((select id from public.delivery_templates limit 1),now()-interval '1 day',now(),now()+interval '1 hour',gen_random_uuid())$$,'future_window_required'), 'plan reuse requires a fresh future window');
select t.as_user('driver');
select t.assert((select count(*) from public.delivery_templates)=0, 'delivery templates remain sender-private');
reset role;
insert into public.delivery_requests(id,owner_id,pickup,dropoff,payload_kg,handling_note,cargo_profile,volume_m3,require_verified_photos,require_loading_check,require_recipient_code)
values ('10000000-0000-0000-0000-000000000004','sender','SRID=4326;POINT(-122.680 45.5055)','SRID=4326;POINT(-122.620 45.5112)',10,'SYNTHETIC verified handoff','[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]',0.2,false,true,true);
select t.as_user('sender');
select public.propose_loop('10000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000001');
select public.accept_loop('10000000-0000-0000-0000-000000000004');
select t.assert(t.raises($$select * from private.recipient_challenges$$,'permission denied'), 'recipient code hashes are never client-readable');
select t.assert(length(public.issue_recipient_code('10000000-0000-0000-0000-000000000004'))=12, 'sender obtains a private recipient code');
select t.as_user('driver');
select public.accept_loop('10000000-0000-0000-0000-000000000004');
select t.assert(t.raises($$select public.record_handoff('10000000-0000-0000-0000-000000000004','pickup','handoffs/10000000-0000-0000-0000-000000000004/pickup-a.png')$$,'photo_not_verified'), 'strict pickup cannot be forged with a nonexistent object key');
select t.assert(t.raises($$select public.attest_handoff('10000000-0000-0000-0000-000000000004','pickup','handoffs/10000000-0000-0000-0000-000000000004/pickup-a.png','driver',10,'image/png','etag')$$,'permission denied'), 'clients cannot forge server photo verification');
reset role;
set role service_role;
select public.attest_handoff('10000000-0000-0000-0000-000000000004','pickup','handoffs/10000000-0000-0000-0000-000000000004/pickup-a.png','driver',10,'image/png','etag');
reset role;
select t.as_user('driver');
select t.assert(t.raises($$select public.record_handoff('10000000-0000-0000-0000-000000000004','pickup','handoffs/10000000-0000-0000-0000-000000000004/pickup-a.png')$$,'loading_check_required'), 'verified pickup still requires the driver loading checklist');
select t.assert(t.raises($$select public.record_loading_check('10000000-0000-0000-0000-000000000004',true,false,true)$$,'complete_loading_check_required'), 'partial loading checks fail explicitly');
select public.record_loading_check('10000000-0000-0000-0000-000000000004',true,true,true);
select public.record_handoff('10000000-0000-0000-0000-000000000004','pickup','handoffs/10000000-0000-0000-0000-000000000004/pickup-a.png');
reset role;
select t.assert(t.raises($$select public.attest_handoff('10000000-0000-0000-0000-000000000004','pickup','handoffs/10000000-0000-0000-0000-000000000004/pickup-a.png','driver',10,'image/png','changed-etag')$$,'photo_changed_after_recording'), 'reconfirmation cannot rewrite the recorded object fingerprint');
set role service_role;
select public.attest_handoff('10000000-0000-0000-0000-000000000004','delivery','handoffs/10000000-0000-0000-0000-000000000004/delivery-a.png','driver',10,'image/png','etag');
reset role;
update private.recipient_challenges set code_hash=encode(sha256(convert_to('123abc456def','UTF8')),'hex') where request_id='10000000-0000-0000-0000-000000000004';
select t.as_user('driver');
select t.assert(public.record_handoff('10000000-0000-0000-0000-000000000004','delivery','handoffs/10000000-0000-0000-0000-000000000004/delivery-a.png')='accepted_by_both', 'delivery photo alone does not complete a code-required loop');
select t.assert((public.confirm_recipient_code('10000000-0000-0000-0000-000000000004','000000000000')->>'ok')::boolean=false, 'wrong recipient code returns an explicit failure');
reset role;
select t.assert((select attempts from private.recipient_challenges where request_id='10000000-0000-0000-0000-000000000004')=1, 'failed code attempts persist rather than rolling back');
select t.assert((select count(*) from public.savings_ledger where request_id='10000000-0000-0000-0000-000000000004')=0, 'ledger credit waits for recipient confirmation');
select t.as_user('driver');
select public.confirm_recipient_code('10000000-0000-0000-0000-000000000004','000000000000') from generate_series(1,4);
select t.assert(public.confirm_recipient_code('10000000-0000-0000-0000-000000000004','123abc456def')->>'error'='recipient_code_locked', 'five wrong attempts lock even the correct old code');
select t.as_user('sender');
select t.assert(t.raises($$select public.confirm_recipient_code('10000000-0000-0000-0000-000000000004','123abc456def')$$,'matched_driver_required'), 'sender cannot impersonate recipient confirmation');
select public.issue_recipient_code('10000000-0000-0000-0000-000000000004') as recipient_replacement \gset
select t.as_user('driver');
select t.assert((public.confirm_recipient_code('10000000-0000-0000-0000-000000000004',:'recipient_replacement')->>'ok')::boolean, 'sender replacement resets lockout and completes with its new code');
select t.assert((public.confirm_recipient_code('10000000-0000-0000-0000-000000000004',:'recipient_replacement')->>'ok')::boolean, 'confirmation retries stay idempotent');
reset role;
select t.assert((select count(*) from public.savings_ledger where request_id='10000000-0000-0000-0000-000000000004')=2, 'recipient confirmation credits each party exactly once');
insert into public.return_legs(id,owner_id,route,max_detour_meters,capacity_kg,cargo_profile,depart_at,capacity_m3)
  select '10000000-0000-0000-0000-000000000005',owner_id,route,max_detour_meters,capacity_kg,cargo_profile,now()+interval '1 day',1
  from public.return_legs where id='10000000-0000-0000-0000-000000000001';
select t.as_user('driver');
select public.add_cargo_compartment('10000000-0000-0000-0000-000000000005','Separate A','ambient',50,0.4);
select public.add_cargo_compartment('10000000-0000-0000-0000-000000000005','Separate B','ambient',50,0.4);
reset role;
insert into public.delivery_requests(id,owner_id,pickup,dropoff,payload_kg,handling_note,cargo_profile,volume_m3)
  select '10000000-0000-0000-0000-000000000006','sender',pickup,dropoff,10,'SYNTHETIC odour-producing cargo','[0,0.6,0.6,0.4,0.9,0,0.6,0.8]',0.1
  from public.delivery_requests where id='10000000-0000-0000-0000-000000000002';
insert into public.delivery_requests(id,owner_id,pickup,dropoff,payload_kg,handling_note,cargo_profile,volume_m3)
  select '10000000-0000-0000-0000-000000000007','sender',pickup,dropoff,10,'SYNTHETIC odour-absorbing cargo',cargo_profile,0.1
  from public.delivery_requests where id='10000000-0000-0000-0000-000000000002';
select t.as_user('sender');
select public.propose_loop('10000000-0000-0000-0000-000000000006','10000000-0000-0000-0000-000000000005');
select public.propose_loop('10000000-0000-0000-0000-000000000007','10000000-0000-0000-0000-000000000005');
select t.assert((select count(distinct matched_compartment_id) from public.delivery_requests where matched_leg_id='10000000-0000-0000-0000-000000000005')=2, 'conflicting loads use separate compatible bays, not the same bay with spare room');
select t.as_user('driver');
select public.create_cooperative('SYNTHETIC delivery plan network') as plan_network \gset
select public.create_cooperative_invite(:'plan_network') as plan_invite \gset
select t.as_user('sender');
select public.join_cooperative(:'plan_invite');
reset role;
update public.delivery_requests set cooperative_id=:'plan_network' where id='10000000-0000-0000-0000-000000000002';
select t.as_user('sender');
select public.save_delivery_template('10000000-0000-0000-0000-000000000002','SYNTHETIC private delivery plan');
select public.post_delivery_template((select id from public.delivery_templates where name='SYNTHETIC private delivery plan'),now()+interval '3 days',now()+interval '3 days 1 hour',now()+interval '3 days 2 hours',gen_random_uuid()) as private_delivery \gset
select t.assert((select cooperative_id from public.delivery_requests where id=:'private_delivery')=:'plan_network'::uuid, 'delivery plans preserve private matching networks');
select t.assert((select cooperative_id is null from public.delivery_requests where id=:'planned_request'), 'later source edits cannot change an earlier plan snapshot');
select t.as_user('driver');
select public.remove_cooperative_member(:'plan_network','sender');
select t.as_user('sender');
select t.assert(t.raises($$select public.post_delivery_template((select id from public.delivery_templates where name='SYNTHETIC private delivery plan'),now()+interval '3 days',now()+interval '3 days 1 hour',now()+interval '3 days 2 hours',gen_random_uuid())$$,'cooperative_membership_required'), 'revoked delivery plans never fall back to public');
reset role;
insert into public.delivery_requests(owner_id,pickup,dropoff,payload_kg,handling_note,cargo_profile,volume_m3,matched_leg_id,handshake_status,handling_minutes)
  select 'sender',pickup,dropoff,0.5,'SYNTHETIC planning-limit fixture',cargo_profile,0.001,
    '10000000-0000-0000-0000-000000000005','proposed',0
  from public.delivery_requests cross join generate_series(1,18) where id='10000000-0000-0000-0000-000000000007';
insert into public.delivery_requests(id,owner_id,pickup,dropoff,payload_kg,handling_note,cargo_profile,volume_m3)
  select '10000000-0000-0000-0000-000000000008','sender',pickup,dropoff,0.5,'SYNTHETIC twenty-first load',cargo_profile,0.001
  from public.delivery_requests where id='10000000-0000-0000-0000-000000000007';
select t.as_user('sender');
select t.assert(public.match_diagnostics_for_request('10000000-0000-0000-0000-000000000008')->'rejections' @> '[{"reason":"stop_limit"}]', 'exactly twenty reserved deliveries reject a twenty-first explicitly');
select t.assert(t.raises($$select public.propose_loop('10000000-0000-0000-0000-000000000008','10000000-0000-0000-0000-000000000005')$$,'leg_not_compatible'), 'planning limit is enforced at booking, not just diagnostics');
reset role;
rollback;

-- 11. Opt-in, last-position-only live tracking (synthetic coordinates only) --------------------
begin;
insert into public.return_legs(id,owner_id,route,max_detour_meters,capacity_kg,cargo_profile,depart_at)
values ('20000000-0000-0000-0000-000000000001','driver',
  'SRID=4326;LINESTRING(-122.690 45.505,-122.610 45.512)',800,70,'[0.3,0.6,0.6,0.6,0.3,0.2,0.5,0.4]',now()+interval '1 day');
insert into public.delivery_requests(id,owner_id,pickup,dropoff,payload_kg,handling_note,cargo_profile,
  matched_leg_id,handshake_status,sender_accepted,driver_accepted,courier_quote_usd,loop_price_usd,marginal_cost_usd,added_km,delivery_km)
select ('20000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid, case when n=4 then 'rival' else 'sender' end,
  'SRID=4326;POINT(-122.680 45.5055)','SRID=4326;POINT(-122.620 45.5112)',10,'SYNTHETIC GPS fixture',
  '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]','20000000-0000-0000-0000-000000000001','accepted_by_both',true,true,20,10,5,1,5
from generate_series(2,4) n;
select t.as_user('sender');
select t.assert(t.raises($$select public.start_delivery_tracking('20000000-0000-0000-0000-000000000002')$$,'accepted_driver_required'), 'sender cannot publish driver GPS');
select t.assert(public.delivery_tracking_for_request('20000000-0000-0000-0000-000000000002')->'position'='null', 'no GPS before explicit driver consent');
select t.as_user('driver');
select public.start_delivery_tracking('20000000-0000-0000-0000-000000000002') as tracking_session \gset
select public.publish_delivery_location('20000000-0000-0000-0000-000000000002',:'tracking_session',45.506,-122.67,12,clock_timestamp());
select t.assert((select count(*) from public.delivery_locations)=1, 'only the last position is stored');
select t.assert(t.raises($$insert into public.delivery_locations(request_id,latitude,longitude,accuracy_m,observed_at,recorded_at,expires_at)
values ('20000000-0000-0000-0000-000000000003',0,0,1,now(),now(),now()+interval '1 hour')$$,'permission denied'), 'clients cannot bypass GPS consent/validation with direct writes');
select t.assert(t.raises($$select public.publish_delivery_location('20000000-0000-0000-0000-000000000002',(select session_id from private.tracking_sessions limit 1),0,0,1,now())$$,'permission denied'), 'session nonces are never client-readable');
select t.assert(t.raises(format($$select public.publish_delivery_location('20000000-0000-0000-0000-000000000002',%L,91,0,1,now())$$,:'tracking_session'),'invalid_tracking_position'), 'out-of-range latitude fails explicitly');
select t.assert(t.raises(format($$select public.publish_delivery_location('20000000-0000-0000-0000-000000000002',%L,0,0,'NaN',now())$$,:'tracking_session'),'invalid_tracking_position'), 'non-finite accuracy fails explicitly');
select t.assert(t.raises(format($$select public.publish_delivery_location('20000000-0000-0000-0000-000000000002',%L,0,0,1,now()-interval '61 seconds')$$,:'tracking_session'),'invalid_tracking_time'), 'cached GPS cannot be relabelled fresh');
select t.assert(t.raises(format($$select public.publish_delivery_location('20000000-0000-0000-0000-000000000002',%L,0,0,1,now())$$,:'tracking_session'),'tracking_rate_limited'), 'server enforces five-second minimum updates');
reset role;
update public.delivery_locations set recorded_at=clock_timestamp()-interval '5 seconds' where request_id='20000000-0000-0000-0000-000000000002';
select t.as_user('driver');
select public.publish_delivery_location('20000000-0000-0000-0000-000000000002',:'tracking_session',45.507,-122.66,10,clock_timestamp());
select t.assert((select count(*) from public.delivery_locations)=1, 'a subsequent update overwrites the point rather than accumulating history');
select t.as_user('sender');
select t.assert((public.delivery_tracking_for_request('20000000-0000-0000-0000-000000000002')->'position'->>'latitude')::float=45.507, 'accepted sender sees driver latest position');
select t.assert(t.raises($$select public.stop_delivery_tracking('20000000-0000-0000-0000-000000000002')$$,'accepted_driver_required'), 'sender cannot stop driver sharing');
select t.as_user('rival');
select t.assert((select count(*) from public.delivery_locations)=0, 'outsider cannot read GPS');
select t.assert(public.delivery_tracking_for_request('20000000-0000-0000-0000-000000000004')->'position'='null', 'another sender on the same pooled trip cannot see GPS consented only for the first delivery');
select t.assert(t.raises($$select public.delivery_tracking_for_request('20000000-0000-0000-0000-000000000002')$$,'unlocked_party_required'), 'GPS RPC does not bypass request RLS');
select t.as_user(null);
select t.assert(t.raises($$select * from public.delivery_locations$$,'permission denied'), 'anonymous GPS reads blocked');
select t.assert(t.raises($$select public.start_delivery_tracking('20000000-0000-0000-0000-000000000002')$$,'permission denied'), 'anonymous sharing blocked');
select t.as_user('driver');
select t.assert(public.stop_delivery_tracking('20000000-0000-0000-0000-000000000002',:'tracking_session'), 'explicit stop revokes consent');
select t.assert((select count(*) from public.delivery_locations)=0, 'stop deletes GPS, not just its visibility');
select t.assert(t.raises(format($$select public.publish_delivery_location('20000000-0000-0000-0000-000000000002',%L,0,0,1,now())$$,:'tracking_session'),'tracking_session_inactive'), 'late GPS writes cannot resurrect stopped sharing');
select public.start_delivery_tracking('20000000-0000-0000-0000-000000000002') as tracking_replacement \gset
select t.assert(not public.stop_delivery_tracking('20000000-0000-0000-0000-000000000002',:'tracking_session'), 'old-tab cleanup cannot revoke a newer session');
select t.assert(t.raises(format($$select public.publish_delivery_location('20000000-0000-0000-0000-000000000002',%L,0,0,1,now())$$,:'tracking_session'),'tracking_session_inactive'), 'old nonce cannot publish into a new sharing session');
select public.publish_delivery_location('20000000-0000-0000-0000-000000000002',:'tracking_replacement',90,180,10000,clock_timestamp());
reset role;
update public.delivery_locations set observed_at=clock_timestamp()-interval '61 seconds' where request_id='20000000-0000-0000-0000-000000000002';
select t.as_user('sender');
select t.assert(public.delivery_tracking_for_request('20000000-0000-0000-0000-000000000002')->'position'<>'null', 'stale but unexpired fix remains labelled/displayable');
reset role;
update public.delivery_locations set expires_at=clock_timestamp()-interval '1 second' where request_id='20000000-0000-0000-0000-000000000002';
update private.tracking_sessions set expires_at=clock_timestamp()-interval '1 second' where request_id='20000000-0000-0000-0000-000000000002';
select t.as_user('sender');
select t.assert((select count(*) from public.delivery_locations)=0, 'expiry is enforced by RLS');
select t.assert(public.delivery_tracking_for_request('20000000-0000-0000-0000-000000000002')->'position'='null', 'expired positions are absent from the map RPC');
select t.as_user('driver');
select t.assert(t.raises(format($$select public.publish_delivery_location('20000000-0000-0000-0000-000000000002',%L,0,0,1,now())$$,:'tracking_replacement'),'tracking_session_inactive'), 'expired consent needs a new explicit Start');
reset role;
set role service_role;
select public.refresh_ledger_rollups();
reset role;
select t.assert((select count(*) from public.delivery_locations)=0, 'existing nightly rollup path purges expired GPS at rest');
select t.as_user('driver');
select public.start_delivery_tracking('20000000-0000-0000-0000-000000000003') as cancel_session \gset
select public.publish_delivery_location('20000000-0000-0000-0000-000000000003',:'cancel_session',45.506,-122.67,12,clock_timestamp());
select t.as_user('sender');
select public.cancel_loop('20000000-0000-0000-0000-000000000003','SYNTHETIC GPS cancellation');
reset role;
select t.assert(not exists(select 1 from private.tracking_sessions where request_id='20000000-0000-0000-0000-000000000003'), 'cancellation deletes consent and cascades GPS cleanup');
select t.as_user('driver');
select public.start_delivery_tracking('20000000-0000-0000-0000-000000000004') as delivered_session \gset
select public.publish_delivery_location('20000000-0000-0000-0000-000000000004',:'delivered_session',45.506,-122.67,12,clock_timestamp());
select public.record_handoff('20000000-0000-0000-0000-000000000004','pickup','handoffs/20000000-0000-0000-0000-000000000004/pickup-synthetic.png');
select public.record_handoff('20000000-0000-0000-0000-000000000004','delivery','handoffs/20000000-0000-0000-0000-000000000004/delivery-synthetic.png');
select t.assert((public.delivery_tracking_for_request('20000000-0000-0000-0000-000000000004')->>'active')::boolean=false, 'terminal status tells the browser to clear its watch');
select t.assert(t.raises($$select public.start_delivery_tracking('20000000-0000-0000-0000-000000000004')$$,'accepted_driver_required'), 'completed deliveries cannot restart GPS');
reset role;
select t.assert((select count(*) from public.delivery_locations)=0, 'delivery deletes GPS immediately without relying on browser cleanup');
rollback;

drop schema t cascade;
select 'ALL SQL TESTS PASSED' as result;
