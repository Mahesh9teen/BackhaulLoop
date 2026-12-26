-- Analytics tests: own-data-only outcomes, corridors, weekdays and timing; network corridors appear only with at least 3 loops and 3 different
-- businesses. Rolled back.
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
insert into public.producer_profiles (user_id, business_name, vehicle_type)
  select u, 'SYNTHETIC ' || u, 'ambient_van' from unnest(array['an-me', 'an-d1', 'an-d2', 'an-x', 'an-y', 'an-z']) u;
insert into public.return_legs (id, owner_id, route, max_detour_meters, capacity_kg, cargo_profile, depart_at, status)
  select ('f7000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, u, 'SRID=4326;LINESTRING(-122.68 45.508, -122.61 45.512)', 800, 100, '[0.3,0.6,0.6,0.6,0.3,0.2,0.5,0.4]', now() + interval '1 day', 'closed'
  from (values (1, 'an-me'), (2, 'an-d1'), (3, 'an-d2')) v(n, u);

-- loop(id suffix, sender, leg suffix, from-zone anchor, to-zone anchor, kg, delivered_at, minutes waiting, minutes in transit, minutes late)
create function t.loop(n int, sender text, leg int, a text, b text, kg numeric, delivered timestamptz, wait_min int, transit_min int, late_min int) returns void language plpgsql as $$
declare pts jsonb := '{"A":"POINT(-122.680757 45.507986)","B":"POINT(-122.667929 45.530469)","E":"POINT(-122.610201 45.512483)","F":"POINT(-122.610201 45.539463)"}';
begin
  insert into public.delivery_requests (id, owner_id, pickup, dropoff, payload_kg, handling_note, cargo_profile, matched_leg_id, sender_accepted, driver_accepted,
    handshake_status, accepted_at, picked_up_at, delivered_at, estimated_delivery_at)
  values (('f8000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, sender, ('SRID=4326;' || (pts->>a))::geography, ('SRID=4326;' || (pts->>b))::geography, kg, 'SYNTHETIC',
    '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]', ('f7000000-0000-0000-0000-0000000000' || lpad(leg::text, 2, '0'))::uuid, true, true, 'delivered',
    delivered - make_interval(mins => wait_min + transit_min), delivered - make_interval(mins => transit_min), delivered, delivered - make_interval(mins => late_min));
end $$;

-- Corridor A->E: 3 loops, 5 businesses. Mondays and a Wednesday.
select t.loop(1, 'an-me', 2, 'A', 'E', 10, '2026-12-21 10:00:00+00', 30, 20, 0);
select t.loop(2, 'an-x',  3, 'A', 'E', 20, '2026-12-21 11:00:00+00', 10, 40, 0);
select t.loop(3, 'an-y',  1, 'A', 'E', 5,  '2026-12-23 09:00:00+00', 20, 30, -10);
-- Corridor B->F: 3 loops but only 2 businesses (an-x and an-d1): too identifiable for the network view.
select t.loop(4, 'an-x', 2, 'B', 'F', 1, '2026-12-22 10:00:00+00', 5, 5, 0);
select t.loop(5, 'an-x', 2, 'B', 'F', 1, '2026-12-22 11:00:00+00', 5, 5, 0);
select t.loop(6, 'an-x', 2, 'B', 'F', 1, '2026-12-22 12:00:00+00', 5, 5, 0);
-- Corridor A->F: 2 loops for me only.
select t.loop(7, 'an-me', 2, 'A', 'F', 3, '2026-12-23 10:00:00+00', 15, 15, 0);
select t.loop(8, 'an-me', 2, 'A', 'F', 4, '2026-12-23 12:00:00+00', 15, 15, 0);
-- Two cancelled loops involving me: one I cancelled, one they cancelled.
insert into public.delivery_requests (id, owner_id, pickup, dropoff, payload_kg, handling_note, cargo_profile, handshake_status, cancelled_leg_id, cancelled_at, cancelled_by, cancellation_reason)
values ('f8000000-0000-0000-0000-000000000091', 'an-me', 'SRID=4326;POINT(-122.680757 45.507986)', 'SRID=4326;POINT(-122.610201 45.512483)', 2, 'SYNTHETIC', '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]', 'cancelled', 'f7000000-0000-0000-0000-000000000002', now(), 'an-me', 'mine'),
       ('f8000000-0000-0000-0000-000000000092', 'an-me', 'SRID=4326;POINT(-122.680757 45.507986)', 'SRID=4326;POINT(-122.610201 45.512483)', 2, 'SYNTHETIC', '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]', 'cancelled', 'f7000000-0000-0000-0000-000000000002', now(), 'an-d1', 'theirs');

-- 1. My own numbers -----------------------------------------------------------------------------------------------------------------------------
select t.as_user('an-me');
select public.my_analytics()::text as mine \gset
select t.assert((:'mine'::jsonb#>>'{totals,delivered}')::int = 4, 'four delivered loops involve me (1, 7 and 8 as sender, 3 as driver)');
select t.assert((:'mine'::jsonb#>>'{totals,as_sender}')::int = 3 and (:'mine'::jsonb#>>'{totals,as_driver}')::int = 1, 'split by role');
select t.assert((:'mine'::jsonb#>>'{totals,kg_moved}')::numeric = 22, 'kilograms moved add up (10 + 5 + 3 + 4)');
select t.assert((:'mine'::jsonb#>>'{totals,cancelled_by_me}')::int = 1 and (:'mine'::jsonb#>>'{totals,cancelled_by_them}')::int = 1, 'cancellations are split by who cancelled');
select t.assert((:'mine'::jsonb#>'{by_status,delivered}') = '4'::jsonb and (:'mine'::jsonb#>'{by_status,cancelled}') = '2'::jsonb, 'outcomes by status');
select t.assert(not (:'mine' like '%an-x%') and not (:'mine' like '%an-y%'), 'no other business appears');
select t.assert((:'mine'::jsonb#>>'{corridors,0,loops}')::int = 2 and jsonb_array_length(:'mine'::jsonb->'corridors') = 2, 'corridors are ranked and limited to my own loops');
select t.assert((:'mine'::jsonb#>>'{corridors,0,from}') is not null and (:'mine'::jsonb#>>'{corridors,0,to}') is not null, 'corridors name their zones');
select t.assert((select sum(v::int) from jsonb_array_elements_text(:'mine'::jsonb->'weekdays') v) = 4 and jsonb_array_length(:'mine'::jsonb->'weekdays') = 7, 'weekday counts cover the 4 delivered loops');
select t.assert((:'mine'::jsonb#>>'{weekdays,0}')::int = 1 and (:'mine'::jsonb#>>'{weekdays,2}')::int = 3, 'one Monday loop and three Wednesday loops');
select t.assert((:'mine'::jsonb#>>'{timing,timed_loops}')::int = 4, 'all four loops have timing');
select t.assert((:'mine'::jsonb#>>'{timing,avg_wait_seconds}')::int = 1200 and (:'mine'::jsonb#>>'{timing,avg_transit_seconds}')::int = 1200, 'average waiting (30,20,15,15 min = 20) and transit (20,30,15,15 min = 20)');
select t.assert((:'mine'::jsonb#>>'{timing,on_plan_pct}')::int = 100, 'every loop landed within five minutes of plan (late by 0 or early)');
select t.assert(t.raises($$select public.my_analytics('Mars/Olympus')$$, 'invalid_timezone'), 'an unknown time zone is refused');
select (public.my_analytics('Pacific/Kiritimati')#>'{weekdays}')::text as kolkata \gset
select t.assert(:'kolkata'::jsonb <> (:'mine'::jsonb->'weekdays'), 'the weekday split follows the requested time zone');

-- 2. A business with no loops sees zeros, not anyone else's data ------------------------------------------------------------------------------
select t.as_user('an-z');
select t.assert((public.my_analytics()#>>'{totals,delivered}')::int = 0 and jsonb_array_length(public.my_analytics()->'corridors') = 0, 'an uninvolved business sees nothing');
select t.as_user(null);
select t.assert(t.raises($$select public.my_analytics()$$, 'permission denied'), 'anonymous callers cannot read analytics');
select t.assert(t.raises($$select public.network_corridors()$$, 'permission denied'), 'nor the network view');

-- 3. Network corridors: 3+ loops and 3+ businesses only -------------------------------------------------------------------------------------
-- (The migrations seed one delivered A to E loop, so that corridor has 4 loops here; the assertions are about which corridors appear.)
select t.as_user('an-z');
select public.network_corridors()::text as net \gset
select t.assert(exists (select 1 from jsonb_array_elements(:'net'::jsonb) e where e->>'from' = 'Zone A' and e->>'to' = 'Zone E' and (e->>'loops')::int >= 3), 'the A to E corridor (3+ loops, 5 businesses) is shown');
select t.assert(not exists (select 1 from jsonb_array_elements(:'net'::jsonb) e where e->>'from' = 'Zone B' and e->>'to' = 'Zone F'), 'a corridor with 3 loops but only 2 businesses is hidden');
select t.assert(not exists (select 1 from jsonb_array_elements(:'net'::jsonb) e where e->>'from' = 'Zone A' and e->>'to' = 'Zone F'), 'a corridor with fewer than 3 loops is hidden');
select t.assert(not (:'net' like '%an-%') and not (:'net' like '%SYNTHETIC%'), 'no business is named or identifiable');
rollback;
select 'ALL ANALYTICS SQL TESTS PASSED';