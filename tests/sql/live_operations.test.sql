-- Run-sheet, trip GPS, shareable tracking, feasibility preview, radar, instant matching and notification outbox tests.
-- Uses its own users and Seattle-area geometry so earlier fixtures can never match. Everything is rolled back.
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
  ('ops-sender', 'SYNTHETIC ops sender', 'ambient_van'), ('ops-sender2', 'SYNTHETIC ops sender 2', 'ambient_van'),
  ('ops-driver', 'SYNTHETIC ops driver', 'ambient_van'), ('ops-driver2', 'SYNTHETIC ops driver 2', 'ambient_van'),
  ('ops-rival', 'SYNTHETIC ops rival', 'ambient_van'), ('ops-prober', 'SYNTHETIC ops prober', 'ambient_van');

insert into public.return_legs (id, owner_id, route, max_detour_meters, capacity_kg, cargo_profile, depart_at) values
  ('30000000-0000-0000-0000-0000000000a1', 'ops-driver',
   'SRID=4326;LINESTRING(-122.40 47.60, -122.36 47.61, -122.32 47.62)', 800, 100, '[0.3,0.6,0.6,0.6,0.3,0.2,0.5,0.4]', now() + interval '1 hour');
insert into public.delivery_requests (id, owner_id, pickup, dropoff, payload_kg, handling_note, cargo_profile) values
  ('30000000-0000-0000-0000-0000000000b1', 'ops-sender',  'SRID=4326;POINT(-122.390 47.6025)', 'SRID=4326;POINT(-122.350 47.6125)', 10, 'SYNTHETIC secret note one', '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]'),
  ('30000000-0000-0000-0000-0000000000b2', 'ops-sender2', 'SRID=4326;POINT(-122.380 47.6050)', 'SRID=4326;POINT(-122.340 47.6150)', 10, 'SYNTHETIC secret note two', '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]'),
  ('30000000-0000-0000-0000-0000000000b3', 'ops-sender',  'SRID=4326;POINT(-122.370 47.6075)', 'SRID=4326;POINT(-122.330 47.6175)', 15, 'SYNTHETIC secret note three', '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]');

-- 1. Feasibility preview: same evaluator as booking, nothing persisted ---------------------------------------------------
select t.as_user('ops-sender2');
select public.preview_request_feasibility('SRID=4326;POINT(-122.390 47.6025)', 'SRID=4326;POINT(-122.350 47.6125)', 12, '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]') as fit \gset
select t.assert((:'fit'::jsonb->>'safe_matches')::int = 1, 'forward preview finds the open leg');
select t.assert((:'fit'::jsonb#>>'{best,loop_price}')::numeric > 0 and (:'fit'::jsonb#>>'{best,sender_saves}')::numeric > 0, 'preview prices the best loop');
select t.assert(:'fit'::jsonb::text !~* 'added_km|estimated|delivery_km' and (:'fit'::jsonb#>>'{best,loop_price}')::numeric = round((:'fit'::jsonb#>>'{best,loop_price}')::numeric), 'preview returns only whole-dollar figures, never route-derived distances or times');
select t.assert(:'fit'::jsonb::text !~ '30000000', 'preview never exposes a leg or request id');
select public.preview_request_feasibility('SRID=4326;POINT(-122.350 47.6125)', 'SRID=4326;POINT(-122.390 47.6025)', 12, '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]') as backtrack \gset
select t.assert((:'backtrack'::jsonb->>'safe_matches')::int = 0 and :'backtrack'::jsonb->'rejections' @> '[{"reason":"backtracking"}]'::jsonb, 'reverse preview explains backtracking');
select public.preview_request_feasibility('SRID=4326;POINT(-122.390 47.6025)', 'SRID=4326;POINT(-122.350 47.6125)', 500, '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]') as heavy \gset
select t.assert((:'heavy'::jsonb->>'safe_matches')::int = 0 and :'heavy'::jsonb->'rejections' @> '[{"reason":"capacity"}]'::jsonb, 'preview reports capacity rejections');
select t.assert(t.raises($$select public.preview_request_feasibility('SRID=4326;POINT(-122.390 47.6025)', 'SRID=4326;POINT(-122.350 47.6125)', 0, '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]')$$, 'payload_kg'), 'invalid previews surface constraint errors');
reset role;
select t.assert((select count(*) from public.delivery_requests where handling_note = 'preview') = 0, 'preview rows are always rolled back');
select t.assert((select count(*) from public.delivery_requests where owner_id like 'ops-%') = 3, 'preview leaves real requests untouched');
select t.as_user(null);
select t.assert(t.raises($$select public.preview_request_feasibility('SRID=4326;POINT(0 0)', 'SRID=4326;POINT(1 1)', 1, '[0,0,0,0,0,0,0,0]')$$, 'permission denied'), 'signed-out visitors cannot preview');

-- 2. Corridor opportunity radar: zone-level only, owner-only for posted legs --------------------------------------------------
select t.as_user('ops-driver');
select public.corridor_radar_for_leg('30000000-0000-0000-0000-0000000000a1') as radar \gset
select t.assert((:'radar'::jsonb->>'count')::int = 3 and (:'radar'::jsonb->>'potential_earnings_usd')::numeric > 0, 'radar counts waiting deliveries on the leg');
select t.assert(:'radar'::jsonb::text !~* 'latitude|pickup|dropoff|handling|secret|30000000|ops-sender|added_km|delivery_km', 'radar exposes zones, weights and whole-dollar earnings only');
select t.as_user('ops-rival');
select t.assert(t.raises($$select public.corridor_radar_for_leg('30000000-0000-0000-0000-0000000000a1')$$, 'leg_not_found'), 'rivals cannot run radar on my leg');
select public.corridor_radar_preview('SRID=4326;LINESTRING(-122.40 47.60, -122.36 47.61, -122.32 47.62)', 800, 100, '[0.3,0.6,0.6,0.6,0.3,0.2,0.5,0.4]', now() + interval '2 hours') as pre \gset
select t.assert((:'pre'::jsonb->>'count')::int = 3, 'a not-yet-posted trip previews the same opportunities');
reset role;
select t.assert((select count(*) from public.return_legs where owner_id = 'ops-rival') = 0, 'radar preview legs are always rolled back');
-- previews accept arbitrary geometry, so each user is throttled
insert into private.preview_log(user_id) select 'ops-prober' from generate_series(1, 60);
select t.as_user('ops-prober');
select t.assert(t.raises($$select public.preview_request_feasibility('SRID=4326;POINT(-122.390 47.6025)', 'SRID=4326;POINT(-122.350 47.6125)', 12, '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]')$$, 'preview_rate_limited'), 'feasibility previews are throttled per user');
select t.assert(t.raises($$select public.corridor_radar_preview('SRID=4326;LINESTRING(-122.40 47.60, -122.36 47.61)', 800, 100, '[0.3,0.6,0.6,0.6,0.3,0.2,0.5,0.4]', now() + interval '2 hours')$$, 'preview_rate_limited'), 'radar previews share the same throttle');
reset role;

-- 3. Instant matching: proposals only, never blocks the insert ------------------------------------------------------------------
insert into public.return_legs (id, owner_id, route, max_detour_meters, capacity_kg, cargo_profile, depart_at) values
  ('30000000-0000-0000-0000-0000000000a2', 'ops-driver2',
   'SRID=4326;LINESTRING(-122.50 47.20, -122.46 47.21, -122.42 47.22)', 800, 100, '[0.3,0.6,0.6,0.6,0.3,0.2,0.5,0.4]', now() + interval '1 hour');
select t.as_user('ops-sender');
insert into public.delivery_requests (pickup, dropoff, payload_kg, handling_note, cargo_profile, instant_match) values
  ('SRID=4326;POINT(-122.490 47.2025)', 'SRID=4326;POINT(-122.450 47.2125)', 10, 'SYNTHETIC instant', '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]', true),
  ('SRID=4326;POINT(-122.490 47.2025)', 'SRID=4326;POINT(-122.450 47.2125)', 10, 'SYNTHETIC manual', '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]', false);
select t.assert((select handshake_status from public.delivery_requests where handling_note = 'SYNTHETIC instant') = 'proposed', 'an instant request is proposed the moment it is posted');
select t.assert((select handshake_status from public.delivery_requests where handling_note = 'SYNTHETIC manual') = 'pending', 'requests without the opt-in wait for a manual proposal');
select t.assert((select not sender_accepted and not driver_accepted from public.delivery_requests where handling_note = 'SYNTHETIC instant'), 'instant matching never accepts for either business');
select t.assert((select count(*) from public.notifications where kind = 'loop_proposed' and (payload->>'instant')::boolean) = 1, 'the sender is told about an instant proposal');
reset role;
select t.assert((select count(*) from public.notifications where recipient_id = 'ops-driver2' and kind = 'loop_proposed' and (payload->>'instant')::boolean) = 1, 'the driver is told about an instant proposal');
-- a waiting instant request is matched as soon as a fitting leg is posted
select t.as_user('ops-sender');
insert into public.delivery_requests (pickup, dropoff, payload_kg, handling_note, cargo_profile, instant_match) values
  ('SRID=4326;POINT(-122.190 47.9825)', 'SRID=4326;POINT(-122.150 47.9925)', 10, 'SYNTHETIC waiting', '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]', true);
select t.assert((select handshake_status from public.delivery_requests where handling_note = 'SYNTHETIC waiting') = 'pending', 'no leg yet: the instant request waits');
select t.as_user('ops-driver2');
insert into public.return_legs (route, max_detour_meters, capacity_kg, cargo_profile, depart_at, instant_match) values
  ('SRID=4326;LINESTRING(-122.20 47.98, -122.16 47.99, -122.12 48.00)', 800, 100, '[0.3,0.6,0.6,0.6,0.3,0.2,0.5,0.4]', now() + interval '1 hour', true);
reset role;
select t.assert((select matched_leg_id from public.delivery_requests where handling_note = 'SYNTHETIC waiting') = (select id from public.return_legs where owner_id = 'ops-driver2' and id <> '30000000-0000-0000-0000-0000000000a2'), 'posting a fitting leg proposes waiting instant requests');
-- a trip that did not opt in never pulls waiting requests in, so its driver can still configure bays first
select t.as_user('ops-sender');
insert into public.delivery_requests (pickup, dropoff, payload_kg, handling_note, cargo_profile, instant_match) values
  ('SRID=4326;POINT(-122.190 47.4825)', 'SRID=4326;POINT(-122.150 47.4925)', 10, 'SYNTHETIC quiet', '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]', true);
select t.as_user('ops-driver2');
insert into public.return_legs (route, max_detour_meters, capacity_kg, cargo_profile, depart_at) values
  ('SRID=4326;LINESTRING(-122.20 47.48, -122.16 47.49, -122.12 47.50)', 800, 100, '[0.3,0.6,0.6,0.6,0.3,0.2,0.5,0.4]', now() + interval '1 hour');
reset role;
select t.assert((select handshake_status from public.delivery_requests where handling_note = 'SYNTHETIC quiet') = 'pending', 'a trip without the opt-in leaves waiting requests untouched');
-- the radar preview inserts a hypothetical leg and must never trigger instant matching
insert into public.delivery_requests (id, owner_id, pickup, dropoff, payload_kg, handling_note, cargo_profile, instant_match) values
  ('30000000-0000-0000-0000-0000000000c4', 'ops-sender', 'SRID=4326;POINT(-122.140 47.6125)', 'SRID=4326;POINT(-122.100 47.6225)', 10, 'SYNTHETIC guarded', '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]', true);
select t.as_user('ops-rival');
select public.corridor_radar_preview('SRID=4326;LINESTRING(-122.15 47.61, -122.11 47.62, -122.07 47.63)', 800, 100, '[0.3,0.6,0.6,0.6,0.3,0.2,0.5,0.4]', now() + interval '2 hours') as guarded \gset
select t.assert((:'guarded'::jsonb->>'count')::int = 1, 'radar sees the waiting request');
reset role;
select t.assert((select handshake_status from public.delivery_requests where id = '30000000-0000-0000-0000-0000000000c4') = 'pending', 'a radar preview never proposes real requests');
select t.assert((select count(*) from public.notifications where request_id = '30000000-0000-0000-0000-0000000000c4') = 0, 'a radar preview never writes notifications');

-- 4. Handshake notifications --------------------------------------------------------------------------------------------------
select t.as_user('ops-sender');
select public.propose_loop('30000000-0000-0000-0000-0000000000b1', '30000000-0000-0000-0000-0000000000a1');
select t.as_user('ops-sender2');
select public.propose_loop('30000000-0000-0000-0000-0000000000b2', '30000000-0000-0000-0000-0000000000a1');
select t.as_user('ops-driver');
select t.assert((select count(*) from public.notifications where kind = 'loop_proposed') = 2, 'the driver is notified of both proposals');
select t.assert((select count(*) from public.notifications where payload::text ~* 'latitude|secret|pickup') = 0, 'notifications never carry addresses or notes');
select t.assert((select count(*) from public.notifications where recipient_id <> 'ops-driver') = 0, 'a user only ever reads their own notifications');
select t.assert(public.mark_notifications_read() = 2, 'mark-all-read touches only my rows');
select t.assert(public.mark_notifications_read() = 0, 'marking read is idempotent');
select public.accept_loop('30000000-0000-0000-0000-0000000000b1');
select t.as_user('ops-sender');
select t.assert((select count(*) from public.notifications where kind = 'loop_accepted' and payload->>'by' = 'driver') = 1, 'the sender hears that the driver accepted');
select public.accept_loop('30000000-0000-0000-0000-0000000000b1');
select t.as_user('ops-driver');
select t.assert((select count(*) from public.notifications where kind = 'loop_confirmed') = 1, 'the other party is told when addresses unlock');
select t.assert((select count(*) from public.notifications where kind = 'loop_accepted' and payload->>'by' = 'sender') = 0, 'the confirming accept sends only the confirmation');
select t.as_user('ops-rival');
select t.assert((select count(*) from public.notifications) = 0, 'rivals read no notifications');
select t.assert(t.raises($$select public.claim_notifications(10)$$, 'permission denied'), 'only the service role can claim outbox rows');
reset role;
set role service_role;
select count(*) > 0 as claimed, array_agg(id) as ids from public.claim_notifications(500) \gset
select t.assert(:'claimed'::boolean, 'the dispatcher can claim undispatched rows');
select public.ack_notifications(:'ids'::uuid[]) > 0 as acked \gset
select t.assert(:'acked'::boolean and (select count(*) from public.claim_notifications(500)) = 0, 'acknowledged rows are not claimed again');
reset role;

-- 5. Driver run-sheet: zones until both accept ----------------------------------------------------------------------------------
select t.as_user('ops-driver');
select public.driver_run_sheet('30000000-0000-0000-0000-0000000000a1') as sheet \gset
select t.assert(jsonb_array_length(:'sheet'::jsonb->'stops') = 4, 'two loads give four ordered stops');
select t.assert(:'sheet'::jsonb->'stops'->0->>'request_id' = '30000000-0000-0000-0000-0000000000b1' and :'sheet'::jsonb->'stops'->0->>'stage' = 'pickup', 'stops follow the route order');
select t.assert((:'sheet'::jsonb->'stops'->0->>'unlocked')::boolean and :'sheet'::jsonb->'stops'->0->>'state' = 'next', 'the first mutually accepted stop is next');
select t.assert(:'sheet'::jsonb->'stops'->0 ? 'latitude' and :'sheet'::jsonb->'stops'->0->>'handling_note' = 'SYNTHETIC secret note one', 'accepted stops carry exact coordinates and notes');
select t.assert(not (:'sheet'::jsonb->'stops'->1 ? 'latitude') and not (:'sheet'::jsonb->'stops'->1 ? 'handling_note') and :'sheet'::jsonb->'stops'->1->>'state' = 'locked', 'proposed stops stay zone-only and locked');
select t.as_user('ops-rival');
select t.assert(t.raises($$select public.driver_run_sheet('30000000-0000-0000-0000-0000000000a1')$$, 'leg_not_found'), 'only the leg owner can read the run-sheet');
select t.as_user('ops-sender');
select t.assert(t.raises($$select public.driver_run_sheet('30000000-0000-0000-0000-0000000000a1')$$, 'leg_not_found'), 'senders cannot read the run-sheet');

-- 6. Trip-level GPS: one share, visible only while a sender's load is next or aboard -----------------------------------
select t.as_user('ops-driver');
select t.assert(t.raises($$select public.start_trip_tracking('30000000-0000-0000-0000-0000000000a2')$$, 'accepted_load_required'), 'a driver cannot share a trip they do not own');
select t.as_user('ops-sender');
select t.assert((public.tracking_for_request('30000000-0000-0000-0000-0000000000b1')->>'driver_sharing')::boolean = false, 'before the driver shares, the sender is told the driver is not active');
select t.as_user('ops-driver');
select public.start_trip_tracking('30000000-0000-0000-0000-0000000000a1') as trip_session \gset
select public.publish_trip_location('30000000-0000-0000-0000-0000000000a1', :'trip_session', 47.601, -122.395, 12, clock_timestamp()) is not null as published \gset
select t.assert(:'published'::boolean, 'the driver publishes a trip position');
select t.assert(t.raises(format($$select public.publish_trip_location('30000000-0000-0000-0000-0000000000a1','%s',47.601,-122.395,12,clock_timestamp())$$, :'trip_session'), 'tracking_rate_limited'), 'positions are rate limited');
select t.assert(t.raises($$select public.publish_trip_location('30000000-0000-0000-0000-0000000000a1',gen_random_uuid(),47.601,-122.395,12,clock_timestamp())$$, 'tracking_session_inactive'), 'a stale session nonce cannot publish');
select t.assert(t.raises($$select * from private.trip_locations$$, 'permission denied'), 'trip positions are not directly readable');
select t.as_user('ops-sender');
select t.assert((public.tracking_for_request('30000000-0000-0000-0000-0000000000b1')#>>'{position,source}') = 'trip', 'the sender whose pickup is next sees the van');
select t.assert((public.tracking_for_request('30000000-0000-0000-0000-0000000000b1')#>>'{position,pickup_latitude}') is not null, 'the sender receives their own stop coordinates');
select t.as_user('ops-sender2');
select t.assert((public.tracking_for_request('30000000-0000-0000-0000-0000000000b2')->>'active')::boolean = false, 'a proposed load is not live');
select t.as_user('ops-driver');
select public.accept_loop('30000000-0000-0000-0000-0000000000b2');
select t.as_user('ops-sender2');
select public.accept_loop('30000000-0000-0000-0000-0000000000b2');
select t.assert((public.tracking_for_request('30000000-0000-0000-0000-0000000000b2')->'position') = 'null'::jsonb, 'a sender whose own stop is not next cannot follow the van');
select t.assert((public.tracking_for_request('30000000-0000-0000-0000-0000000000b2')->>'driver_sharing')::boolean, 'a sender who cannot yet see the van is still told the driver is active');
select t.assert(public.tracking_for_request('30000000-0000-0000-0000-0000000000b2')::text !~* 'latitude|longitude', 'being told the driver is active reveals no position');
select t.as_user('ops-sender');
select t.assert((public.tracking_for_request('30000000-0000-0000-0000-0000000000b1')->>'driver_sharing')::boolean, 'the sender whose stop is next is told the driver is active too');
select t.as_user('ops-driver');
select t.assert((public.tracking_for_request('30000000-0000-0000-0000-0000000000b2')->>'driver_sharing')::boolean, 'the driver sees their own sharing state');
select t.as_user('ops-rival');
select t.assert(t.raises($$select public.tracking_for_request('30000000-0000-0000-0000-0000000000b1')$$, 'unlocked_party_required'), 'rivals cannot read tracking');

-- 7. Shareable tracking link: hash only, no private data, instantly revocable ----------------------------------------------
select t.as_user('ops-sender2');
select t.assert(t.raises($$select public.create_tracking_share('30000000-0000-0000-0000-0000000000b1')$$, 'accepted_sender_required'), 'only the sender can share their delivery');
select t.as_user('ops-sender');
select public.create_tracking_share('30000000-0000-0000-0000-0000000000b1') as share \gset
select (:'share'::jsonb->>'token') as token \gset
select t.assert(length(:'token') = 64 and (public.tracking_share_status('30000000-0000-0000-0000-0000000000b1')->>'active')::boolean, 'the sender gets a 256-bit link token');
reset role;
select t.assert((select count(*) from private.tracking_shares where token_hash = :'token') = 0, 'only a hash of the token is stored');
select t.as_user(null);
select public.shared_tracking(:'token') as pub \gset
select t.assert(:'pub'::jsonb->>'status' = 'awaiting_pickup', 'the link works without signing in');
select t.assert(:'pub'::jsonb#>>'{position,source}' = 'trip' and (:'pub'::jsonb#>>'{position,dropoff_latitude}') is not null, 'the recipient sees the van and the drop-off');
select t.assert(:'pub'::jsonb::text !~* 'secret|pickup_latitude|payload|30000000|ops-', 'the public view hides notes, pickup coordinates, weights and identities');
select t.assert(public.shared_tracking(repeat('0', 64))->>'status' = 'not_found' and public.shared_tracking('nope')->>'status' = 'not_found', 'unknown and malformed tokens look identical');
select t.assert(t.raises($$select public.create_tracking_share('30000000-0000-0000-0000-0000000000b1')$$, 'permission denied'), 'anonymous visitors cannot mint links');
select t.as_user('ops-sender');
select t.assert(public.revoke_tracking_share('30000000-0000-0000-0000-0000000000b1'), 'the sender can revoke the link');
select t.as_user(null);
select t.assert(public.shared_tracking(:'token')->>'status' = 'not_found', 'a revoked link stops working immediately');

-- 8. Pickup, proof photo lookup and stop progress -------------------------------------------------------------------------
select t.as_user('ops-driver');
select t.assert(public.handoff_photo_key('30000000-0000-0000-0000-0000000000b1', 'pickup') is null, 'no photo key before evidence is recorded');
select public.record_handoff('30000000-0000-0000-0000-0000000000b1', 'pickup', 'handoffs/30000000-0000-0000-0000-0000000000b1/pickup-a.png');
select t.assert(public.handoff_photo_key('30000000-0000-0000-0000-0000000000b1', 'pickup') = 'handoffs/30000000-0000-0000-0000-0000000000b1/pickup-a.png', 'the driver can look up the recorded photo');
select t.assert(t.raises($$select public.handoff_photo_key('30000000-0000-0000-0000-0000000000b1', 'thumbnail')$$, 'bad_stage'), 'unknown stages are rejected');
select t.assert(public.driver_run_sheet('30000000-0000-0000-0000-0000000000a1')->'stops'->0->>'state' = 'done', 'a recorded pickup becomes a done stop');
select t.assert(public.driver_run_sheet('30000000-0000-0000-0000-0000000000a1')->'next'->>'request_id' = '30000000-0000-0000-0000-0000000000b2', 'the next stop advances to the next accepted pickup');
select t.as_user('ops-sender');
select t.assert(public.handoff_photo_key('30000000-0000-0000-0000-0000000000b1', 'pickup') is not null, 'the sender can look up the recorded photo');
select t.assert((public.tracking_for_request('30000000-0000-0000-0000-0000000000b1')->'position') = 'null'::jsonb, 'a sender whose load is aboard cannot follow the van to other senders stops');
select t.as_user('ops-sender2');
select t.assert((public.tracking_for_request('30000000-0000-0000-0000-0000000000b2')#>>'{position,source}') = 'trip', 'the next sender sees the van approach');
select t.as_user('ops-rival');
select t.assert(t.raises($$select public.handoff_photo_key('30000000-0000-0000-0000-0000000000b1', 'pickup')$$, 'unlocked_party_required'), 'rivals cannot look up proof photos');

-- 9. Cancellation notifies the other party and stops sharing; completion stops idle trip GPS ------------------------------
select t.as_user('ops-sender2');
select public.cancel_loop('30000000-0000-0000-0000-0000000000b2', 'SYNTHETIC changed plans');
select t.as_user('ops-driver');
select t.assert((select count(*) from public.notifications where kind = 'cancelled') = 1, 'the driver is told about a cancellation');
select public.record_handoff('30000000-0000-0000-0000-0000000000b1', 'delivery', 'handoffs/30000000-0000-0000-0000-0000000000b1/delivery-a.png');
select t.as_user('ops-sender');
select t.assert((select count(*) from public.notifications where kind = 'delivered') = 1, 'the sender is told about the delivery');
select t.assert(public.tracking_for_request('30000000-0000-0000-0000-0000000000b1')->>'active' = 'false', 'a delivered request is no longer live');
reset role;
select t.assert((select count(*) from private.trip_tracking_sessions where leg_id = '30000000-0000-0000-0000-0000000000a1') = 0, 'finishing the last accepted load ends trip GPS sharing on the server');
select t.assert((select count(*) from private.trip_locations) = 0, 'the stored position is deleted with the session');

-- 10. Nightly housekeeping --------------------------------------------------------------------------------------------------------
insert into private.trip_tracking_sessions(leg_id, driver_id, expires_at) values ('30000000-0000-0000-0000-0000000000a2', 'ops-driver2', now() - interval '1 minute');
update public.notifications set created_at = now() - interval '100 days' where kind = 'cancelled';
set role service_role;
select public.refresh_ledger_rollups();
reset role;
select t.assert((select count(*) from private.trip_tracking_sessions) = 0, 'expired trip sessions are purged nightly');
select t.assert((select count(*) from public.notifications where kind = 'cancelled') = 0, 'old notifications are purged nightly');
select t.as_user('ops-driver');
select t.assert(t.raises($$select public.refresh_ledger_rollups()$$, 'permission denied'), 'the nightly RPC stays service-role only');
reset role;
rollback;

drop schema t cascade;
select 'ALL OPS SQL TESTS PASSED' as result;
