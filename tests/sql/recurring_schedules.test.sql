-- Recurring schedule tests: validation, ownership, one occurrence per local date however often it runs, time zones, pause, the nightly entry
-- point being server-only, and erasure working for requests posted from a template. Rolled back.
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
  ('rc-a', 'SYNTHETIC rc a', 'ambient_van'), ('rc-b', 'SYNTHETIC rc b', 'ambient_van');
insert into public.return_legs (id, owner_id, route, max_detour_meters, capacity_kg, cargo_profile, depart_at) values
  ('f5000000-0000-0000-0000-0000000000a1', 'rc-a', 'SRID=4326;LINESTRING(-95.40 29.76, -95.36 29.77, -95.32 29.78)', 800, 100, '[0.3,0.6,0.6,0.6,0.3,0.2,0.5,0.4]', now() + interval '1 hour');
insert into public.delivery_requests (id, owner_id, pickup, dropoff, payload_kg, handling_note, cargo_profile) values
  ('f6000000-0000-0000-0000-000000000001', 'rc-a', 'SRID=4326;POINT(-95.390 29.7625)', 'SRID=4326;POINT(-95.350 29.7725)', 10, 'SYNTHETIC weekly bread', '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]');

select t.as_user('rc-a');
select public.save_route_template('f5000000-0000-0000-0000-0000000000a1', 'Weekly return') as route_tpl \gset
select public.save_delivery_template('f6000000-0000-0000-0000-000000000001', 'Weekly bread') as delivery_tpl \gset
select (extract(isodow from current_date + 3))::int as wd \gset

-- 1. Validation ----------------------------------------------------------------------------------------------------------------------------------
select t.assert(t.raises(format($$select public.create_recurring_schedule('weekly', %L, 'x', '{1}', '07:30', 'UTC')$$, :'route_tpl'), 'invalid_kind'), 'unknown kinds are refused');
select t.assert(t.raises(format($$select public.create_recurring_schedule('trip', %L, 'x', '{1}', '07:30', 'Mars/Olympus')$$, :'route_tpl'), 'invalid_timezone'), 'unknown time zones are refused');
select t.assert(t.raises(format($$select public.create_recurring_schedule('trip', %L, 'x', '{}', '07:30', 'UTC')$$, :'route_tpl'), 'weekdays_required'), 'at least one weekday is needed');
select t.assert(t.raises(format($$select public.create_recurring_schedule('trip', %L, 'x', '{0,8,9}', '07:30', 'UTC')$$, :'route_tpl'), 'weekdays_required'), 'weekdays outside 1 to 7 are ignored');
select t.assert(t.raises($$select public.create_recurring_schedule('trip', gen_random_uuid(), 'x', '{1}', '07:30', 'UTC')$$, 'template_not_found'), 'an unknown template is refused');
select t.assert(t.raises(format($$select public.create_recurring_schedule('delivery', %L, 'x', '{1}', '07:30', 'UTC')$$, :'route_tpl'), 'template_not_found'), 'a route template cannot back a delivery schedule');
select t.as_user('rc-b');
select t.assert(t.raises(format($$select public.create_recurring_schedule('trip', %L, 'x', '{1}', '07:30', 'UTC')$$, :'route_tpl'), 'template_not_found'), 'someone else''s template is refused');
select t.as_user(null);
select t.assert(t.raises(format($$select public.create_recurring_schedule('trip', %L, 'x', '{1}', '07:30', 'UTC')$$, :'route_tpl'), 'permission denied'), 'anonymous callers cannot schedule');

-- 2. A trip schedule makes exactly one occurrence, however often it runs -------------------------------------------------------------------
select t.as_user('rc-a');
select public.create_recurring_schedule('trip', :'route_tpl', ' Weekly return ', array[:wd], '12:00', 'UTC') as sched_trip \gset
select t.assert((select count(*) from public.return_legs where owner_id = 'rc-a') = 2, 'saving the schedule posts the next occurrence at once');
select t.assert((select depart_at = ((current_date + 3) + time '12:00') at time zone 'UTC' from public.return_legs where owner_id = 'rc-a' and id <> 'f5000000-0000-0000-0000-0000000000a1'), 'it departs at the scheduled local time on the right day');
select t.assert(public.run_my_recurring() = 0, 'running again creates nothing');
select t.assert(public.run_my_recurring() = 0, 'and again');
select t.assert((select count(*) from public.return_legs where owner_id = 'rc-a') = 2 and (select count(*) from public.recurring_runs where schedule_id = :'sched_trip') = 1, 'one run is recorded per date');
select t.assert((select name = 'Weekly return' from public.recurring_schedules where id = :'sched_trip'), 'the name is trimmed');

-- 3. Pause and resume --------------------------------------------------------------------------------------------------------------------------
select public.set_recurring_active(:'sched_trip', false);
reset role;
delete from public.recurring_runs;
select t.as_user('rc-a');
select t.assert(public.run_my_recurring() = 0, 'a paused schedule posts nothing');
select public.set_recurring_active(:'sched_trip', true);
select t.assert((select count(*) from public.return_legs where owner_id = 'rc-a') = 3, 'resuming posts the occurrence whose run record is missing');

-- 4. Delivery schedules and time zones ---------------------------------------------------------------------------------------------------------
select public.create_recurring_schedule('delivery', :'delivery_tpl', 'Bread run', array[:wd], '08:00', 'America/New_York', 90, 180) as sched_del \gset
select t.assert((select count(*) from public.delivery_requests where owner_id = 'rc-a' and delivery_template_id is not null) = 1, 'a delivery schedule posts a request from the template');
select t.assert((select pickup_window_start = ((current_date + 3) + time '08:00') at time zone 'America/New_York'
  and pickup_window_end = pickup_window_start + interval '90 minutes' and delivery_due_at = pickup_window_end + interval '180 minutes' and handling_note = 'SYNTHETIC weekly bread'
  from public.delivery_requests where owner_id = 'rc-a' and delivery_template_id is not null), 'windows follow the local time zone and the configured lengths');
select t.assert(public.run_my_recurring() = 0, 'the delivery schedule is idempotent too');

-- 5. Limits and privacy -----------------------------------------------------------------------------------------------------------------------------
select t.as_user('rc-b');
select t.assert((select count(*) from public.recurring_schedules) = 0 and (select count(*) from public.recurring_runs) = 0, 'a rival sees no schedules or runs');
select t.assert(t.raises(format($$select public.set_recurring_active(%L, false)$$, :'sched_trip'), 'schedule_not_found'), 'a rival cannot pause someone else''s schedule');
select t.assert(t.raises($$update public.recurring_schedules set active = false$$, 'permission denied'), 'clients cannot edit schedules directly');
select t.as_user('rc-a');
select public.create_recurring_schedule('trip', :'route_tpl', 's' || g, '{1}', '07:00', 'UTC') from generate_series(1, 8) g;
select t.assert(t.raises(format($$select public.create_recurring_schedule('trip', %L, 'one too many', '{1}', '07:00', 'UTC')$$, :'route_tpl'), 'too_many_schedules'), 'ten schedules per business is the cap');

-- 6. The nightly job is server-only ---------------------------------------------------------------------------------------------------------------
select t.assert(t.raises($$select public.run_recurring_schedules()$$, 'permission denied'), 'signed-in clients cannot run every schedule');
reset role;
set role service_role;
select (public.run_recurring_schedules()->>'schedules')::int as nightly_n \gset
reset role;
select t.assert(:nightly_n = 10, 'the nightly job covers every active schedule');

-- 7. Erasure works for a business with schedules and template-posted requests ------------------------------------------------------------------
set role service_role;
select public.erase_account_data('rc-a');
reset role;
select t.assert((select count(*) from public.recurring_schedules where owner_id = 'rc-a') = 0 and (select count(*) from public.delivery_templates where owner_id = 'rc-a') = 0, 'erasing removes schedules and templates');
rollback;
select 'ALL RECURRING SQL TESTS PASSED';
