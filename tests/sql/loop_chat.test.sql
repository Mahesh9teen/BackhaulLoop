-- Matched-party chat tests: closed until both accept, parties only, append-only, validated, rate limited, unread counts, closes after delivery
-- plus 7 days, and erasure removes only the leaver's own messages. Rolled back.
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
  ('ch-sender', 'SYNTHETIC ch sender', 'ambient_van'), ('ch-driver', 'SYNTHETIC ch driver', 'ambient_van'), ('ch-rival', 'SYNTHETIC ch rival', 'ambient_van');
insert into public.return_legs (id, owner_id, route, max_detour_meters, capacity_kg, cargo_profile, depart_at) values
  ('f3000000-0000-0000-0000-0000000000a1', 'ch-driver', 'SRID=4326;LINESTRING(-95.40 29.76, -95.36 29.77, -95.32 29.78)', 800, 100, '[0.3,0.6,0.6,0.6,0.3,0.2,0.5,0.4]', now() + interval '1 hour');
insert into public.delivery_requests (id, owner_id, pickup, dropoff, payload_kg, handling_note, cargo_profile) values
  ('f4000000-0000-0000-0000-000000000001', 'ch-sender', 'SRID=4326;POINT(-95.390 29.7625)', 'SRID=4326;POINT(-95.350 29.7725)', 10, 'SYNTHETIC note', '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]');

-- 1. Closed until both sides accept -------------------------------------------------------------------------------------------------------
select t.as_user('ch-sender');
select public.propose_loop('f4000000-0000-0000-0000-000000000001', 'f3000000-0000-0000-0000-0000000000a1');
select t.assert(t.raises($$select public.send_loop_message('f4000000-0000-0000-0000-000000000001', 'hello')$$, 'chat_closed'), 'no chat while the loop is only proposed');
select public.accept_loop('f4000000-0000-0000-0000-000000000001');
select t.as_user('ch-driver');
select public.accept_loop('f4000000-0000-0000-0000-000000000001');

-- 2. Parties only, validated -----------------------------------------------------------------------------------------------------------------
select t.as_user('ch-rival');
select t.assert(t.raises($$select public.send_loop_message('f4000000-0000-0000-0000-000000000001', 'hi')$$, 'not_a_party'), 'a rival cannot post');
select t.assert(t.raises($$select public.mark_loop_chat_read('f4000000-0000-0000-0000-000000000001')$$, 'not_a_party'), 'nor mark as read');
select t.as_user(null);
select t.assert(t.raises($$select public.send_loop_message('f4000000-0000-0000-0000-000000000001', 'hi')$$, 'permission denied'), 'anonymous callers cannot post');
select t.as_user('ch-driver');
select t.assert(t.raises($$select public.send_loop_message('f4000000-0000-0000-0000-000000000001', '   ')$$, 'invalid_message'), 'a blank message is refused');
select t.assert(t.raises(format($$select public.send_loop_message('f4000000-0000-0000-0000-000000000001', %L)$$, repeat('x', 501)), 'invalid_message'), 'a message over 500 characters is refused');
select t.assert(public.send_loop_message('f4000000-0000-0000-0000-000000000001', '  On my way, 10 minutes  ') > 0, 'the driver posts a message');
select t.as_user('ch-sender');
select t.assert((select count(*) = 1 and min(body) = 'On my way, 10 minutes' from public.loop_messages), 'the sender reads it, trimmed');
select t.assert((select unread from public.loop_chat_unread() where request_id = 'f4000000-0000-0000-0000-000000000001') = 1, 'one unread message for the sender');
select t.assert(public.send_loop_message('f4000000-0000-0000-0000-000000000001', 'Great, door is open') > 0, 'the sender replies');
select t.assert((select count(*) from public.loop_chat_unread()) = 0, 'sending marks the sender''s own side as read, and own messages are never unread');
select public.mark_loop_chat_read('f4000000-0000-0000-0000-000000000001');
select t.as_user('ch-rival');
select t.assert((select count(*) from public.loop_messages) = 0 and (select count(*) from public.loop_chat_unread()) = 0, 'a rival reads no messages and has no unread');
select t.as_user('ch-driver');
select t.assert((select unread from public.loop_chat_unread()) = 1, 'the driver has the reply unread');
select public.mark_loop_chat_read('f4000000-0000-0000-0000-000000000001');
select t.assert((select count(*) from public.loop_chat_unread()) = 0, 'marking read clears it');

-- 3. Append-only ---------------------------------------------------------------------------------------------------------------------------------
select t.assert(t.raises($$insert into public.loop_messages (request_id, sender_id, body) values ('f4000000-0000-0000-0000-000000000001', 'ch-driver', 'forged')$$, 'permission denied'), 'clients cannot insert directly');
select t.assert(t.raises($$update public.loop_messages set body = 'edited'$$, 'permission denied'), 'clients cannot edit');
select t.assert(t.raises($$delete from public.loop_messages$$, 'permission denied'), 'clients cannot delete');

-- 4. Rate limit ---------------------------------------------------------------------------------------------------------------------------------
reset role;
insert into public.loop_messages (request_id, sender_id, body) select 'f4000000-0000-0000-0000-000000000001', 'ch-driver', 'bulk ' || g from generate_series(1, 29) g;
select t.as_user('ch-driver');
select t.assert(t.raises($$select public.send_loop_message('f4000000-0000-0000-0000-000000000001', 'one too many')$$, 'chat_rate_limited'), 'thirty messages an hour is the cap');
select t.as_user('ch-sender');
select t.assert(public.send_loop_message('f4000000-0000-0000-0000-000000000001', 'my own limit is separate') > 0, 'the cap is per sender');

-- 5. Closing after delivery ----------------------------------------------------------------------------------------------------------------------
select t.as_user('ch-driver');
select public.record_handoff('f4000000-0000-0000-0000-000000000001', 'pickup', 'handoffs/f4000000-0000-0000-0000-000000000001/pickup-a.png');
select public.record_handoff('f4000000-0000-0000-0000-000000000001', 'delivery', 'handoffs/f4000000-0000-0000-0000-000000000001/delivery-a.png');
select t.as_user('ch-sender');
select t.assert(public.send_loop_message('f4000000-0000-0000-0000-000000000001', 'Thanks, received') > 0, 'chat stays open just after delivery');
reset role;
update public.delivery_requests set delivered_at = now() - interval '8 days' where id = 'f4000000-0000-0000-0000-000000000001';
select t.as_user('ch-sender');
select t.assert(t.raises($$select public.send_loop_message('f4000000-0000-0000-0000-000000000001', 'too late')$$, 'chat_closed'), 'chat closes 7 days after delivery');
select t.assert((select count(*) from public.loop_messages) > 30, 'history stays readable to the parties after it closes');

-- 6. Erasure removes only the leaver's messages --------------------------------------------------------------------------------------------
reset role;
update public.delivery_requests set delivered_at = now() where id = 'f4000000-0000-0000-0000-000000000001';
set role service_role;
select public.erase_account_data('ch-driver');
reset role;
select t.assert((select count(*) from public.loop_messages where sender_id = 'ch-driver') = 0, 'the leaver''s messages are deleted');
select t.assert((select count(*) from public.loop_messages where sender_id = 'ch-sender') = 3, 'the other side keeps theirs');
rollback;
select 'ALL CHAT SQL TESTS PASSED';
