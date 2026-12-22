-- Delivery milestone timestamp tests (trigger-stamped, never client-written, party-only visibility). Rolled back.
-- Everything runs in one transaction, so now() is constant; the tests assert presence, ordering and immutability, not elapsed time.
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
  ('ms-sender', 'SYNTHETIC ms sender', 'ambient_van'), ('ms-driver', 'SYNTHETIC ms driver', 'ambient_van'), ('ms-rival', 'SYNTHETIC ms rival', 'ambient_van');
insert into public.return_legs (id, owner_id, route, max_detour_meters, capacity_kg, cargo_profile, depart_at) values
  ('70000000-0000-0000-0000-0000000000a1', 'ms-driver', 'SRID=4326;LINESTRING(-95.40 29.76, -95.36 29.77, -95.32 29.78)', 800, 100, '[0.3,0.6,0.6,0.6,0.3,0.2,0.5,0.4]', now() + interval '1 hour');
insert into public.delivery_requests (id, owner_id, pickup, dropoff, payload_kg, handling_note, cargo_profile) values
  ('70000000-0000-0000-0000-0000000000b1', 'ms-sender', 'SRID=4326;POINT(-95.390 29.7625)', 'SRID=4326;POINT(-95.350 29.7725)', 10, 'SYNTHETIC keep upright', '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]');

-- 1. Nothing is stamped before the stage happens ------------------------------------------------------------------------------------
select t.as_user('ms-sender');
select t.assert((select accepted_at is null and picked_up_at is null and delivered_at is null from public.delivery_requests where id = '70000000-0000-0000-0000-0000000000b1'), 'a new request has no milestones');
select public.propose_loop('70000000-0000-0000-0000-0000000000b1', '70000000-0000-0000-0000-0000000000a1');
select public.accept_loop('70000000-0000-0000-0000-0000000000b1');
select t.assert((select accepted_at is null from public.delivery_requests where id = '70000000-0000-0000-0000-0000000000b1'), 'one acceptance is not a confirmed loop');

-- 2. Both sides accepting stamps accepted_at --------------------------------------------------------------------------------------
select t.as_user('ms-driver');
select public.accept_loop('70000000-0000-0000-0000-0000000000b1');
select t.assert((select accepted_at is not null and picked_up_at is null from public.delivery_requests where id = '70000000-0000-0000-0000-0000000000b1'), 'mutual acceptance stamps accepted_at only');

-- 3. Pickup and delivery stamp their own columns, in order ---------------------------------------------------------------------------
select public.record_handoff('70000000-0000-0000-0000-0000000000b1', 'pickup', 'handoffs/70000000-0000-0000-0000-0000000000b1/pickup-a.png');
select t.assert((select picked_up_at is not null and delivered_at is null and accepted_at <= picked_up_at from public.delivery_requests where id = '70000000-0000-0000-0000-0000000000b1'), 'recording pickup stamps picked_up_at');
select public.record_handoff('70000000-0000-0000-0000-0000000000b1', 'delivery', 'handoffs/70000000-0000-0000-0000-0000000000b1/delivery-a.png');
select t.assert((select delivered_at is not null and picked_up_at <= delivered_at from public.delivery_requests where id = '70000000-0000-0000-0000-0000000000b1'), 'delivery stamps delivered_at after pickup');

-- 3b. Notifications carry how long the stages took --------------------------------------------------------------------------------------
select t.as_user('ms-sender');
select t.assert((select (payload->>'waited_seconds')::int = 0 from public.notifications where kind = 'pickup_recorded' and request_id = '70000000-0000-0000-0000-0000000000b1'), 'the pickup notification says how long after confirmation it was collected');
select t.assert((select (payload->>'transit_seconds')::int = 0 and (payload->>'total_seconds')::int = 0 from public.notifications where kind = 'delivered' and request_id = '70000000-0000-0000-0000-0000000000b1'), 'the delivered notification carries transit and total time');
select t.assert((select count(*) from public.notifications where kind in ('pickup_recorded', 'delivered') and payload ? 'zone_from' and not (payload ? 'pickup' or payload ? 'dropoff' or payload ? 'handling_note')) = 2, 'timings add no address or note to the payload');

-- 4. Stamps are immutable once set and cannot be written by clients -------------------------------------------------------------------
reset role;
create temp table before_stamps as select accepted_at, picked_up_at from public.delivery_requests where id = '70000000-0000-0000-0000-0000000000b1';
update public.delivery_requests set handoff_pickup_key = 'handoffs/70000000-0000-0000-0000-0000000000b1/pickup-b.png', handshake_status = 'accepted_by_both' where id = '70000000-0000-0000-0000-0000000000b1';
select t.assert((select r.accepted_at = b.accepted_at and r.picked_up_at = b.picked_up_at from public.delivery_requests r, before_stamps b where r.id = '70000000-0000-0000-0000-0000000000b1'), 'replacing a photo or re-entering a status never moves a stamp');
select t.as_user('ms-driver');
select t.assert(t.raises($$update public.delivery_requests set accepted_at = now() where id = '70000000-0000-0000-0000-0000000000b1'$$, 'permission denied'), 'clients cannot write accepted_at');
select t.assert(t.raises($$update public.delivery_requests set picked_up_at = now() where id = '70000000-0000-0000-0000-0000000000b1'$$, 'permission denied'), 'clients cannot write picked_up_at');
select t.assert(t.raises($$insert into public.delivery_requests (owner_id, pickup, dropoff, payload_kg, cargo_profile, accepted_at) values ('ms-driver', 'SRID=4326;POINT(-95.39 29.76)', 'SRID=4326;POINT(-95.35 29.77)', 5, '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]', now())$$, 'permission denied'), 'clients cannot pre-fill a milestone on insert');

-- 5. Only the two parties read the timeline --------------------------------------------------------------------------------------------
select t.as_user('ms-sender');
select t.assert((select count(*) from public.delivery_requests where id = '70000000-0000-0000-0000-0000000000b1' and accepted_at is not null) = 1, 'the sender reads the milestones');
select t.as_user('ms-rival');
select t.assert((select count(*) from public.delivery_requests where id = '70000000-0000-0000-0000-0000000000b1') = 0, 'a rival cannot read the request or its timeline');
reset role;
rollback;

drop schema t cascade;
select 'ALL MILESTONE SQL TESTS PASSED' as result;
