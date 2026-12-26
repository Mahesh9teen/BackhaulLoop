-- Ratings and trust tests: only parties of a delivered loop can rate, once, within the window, with validated tags; trust summaries are
-- visible only to the business itself and its counterparties and show an average only from 3 ratings. Rolled back.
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
  ('rt-sender', 'SYNTHETIC rt sender', 'ambient_van'), ('rt-driver', 'SYNTHETIC rt driver', 'ambient_van'), ('rt-rival', 'SYNTHETIC rt rival', 'ambient_van');
insert into public.return_legs (id, owner_id, route, max_detour_meters, capacity_kg, cargo_profile, depart_at) values
  ('f1000000-0000-0000-0000-0000000000a1', 'rt-driver', 'SRID=4326;LINESTRING(-95.40 29.76, -95.36 29.77, -95.32 29.78)', 800, 100, '[0.3,0.6,0.6,0.6,0.3,0.2,0.5,0.4]', now() + interval '1 hour');
insert into public.delivery_requests (id, owner_id, pickup, dropoff, payload_kg, handling_note, cargo_profile) values
  ('f2000000-0000-0000-0000-000000000001', 'rt-sender', 'SRID=4326;POINT(-95.390 29.7625)', 'SRID=4326;POINT(-95.350 29.7725)', 10, 'SYNTHETIC note', '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]');

select t.as_user('rt-sender');
select public.propose_loop('f2000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-0000000000a1');

-- 1. Not before delivery ---------------------------------------------------------------------------------------------------------------
select t.assert(t.raises($$select public.rate_loop('f2000000-0000-0000-0000-000000000001', 5, '{}', null)$$, 'not_delivered'), 'a loop that is not delivered cannot be rated');
select public.accept_loop('f2000000-0000-0000-0000-000000000001');
select t.as_user('rt-driver');
select public.accept_loop('f2000000-0000-0000-0000-000000000001');
select public.record_handoff('f2000000-0000-0000-0000-000000000001', 'pickup', 'handoffs/f2000000-0000-0000-0000-000000000001/pickup-a.png');
select public.record_handoff('f2000000-0000-0000-0000-000000000001', 'delivery', 'handoffs/f2000000-0000-0000-0000-000000000001/delivery-a.png');

-- 2. Who may rate, and with what ---------------------------------------------------------------------------------------------------------
select t.as_user('rt-rival');
select t.assert(t.raises($$select public.rate_loop('f2000000-0000-0000-0000-000000000001', 1, '{}', 'spam')$$, 'not_a_party'), 'a stranger cannot rate');
select t.as_user(null);
select t.assert(t.raises($$select public.rate_loop('f2000000-0000-0000-0000-000000000001', 5, '{}', null)$$, 'permission denied'), 'anonymous callers cannot rate');
select t.as_user('rt-sender');
select t.assert(t.raises($$select public.rate_loop('f2000000-0000-0000-0000-000000000001', 0, '{}', null)$$, 'invalid_stars'), 'zero stars is refused');
select t.assert(t.raises($$select public.rate_loop('f2000000-0000-0000-0000-000000000001', 6, '{}', null)$$, 'invalid_stars'), 'six stars is refused');
select t.assert(t.raises($$select public.rate_loop('f2000000-0000-0000-0000-000000000001', 5, '{rude}', null)$$, 'invalid_tags'), 'unknown tags are refused');
select t.assert(t.raises($$select public.rate_loop('f2000000-0000-0000-0000-000000000001', 5, '{on_time,friendly,careful_handling,clear_instructions,late}', null)$$, 'invalid_tags'), 'more than four tags is refused');
select t.assert(t.raises(format($$select public.rate_loop('f2000000-0000-0000-0000-000000000001', 5, '{}', %L)$$, repeat('x', 301)), 'comment_too_long'), 'a long comment is refused');

-- 3. One rating each, readable by the two parties only ---------------------------------------------------------------------------------
select t.assert((public.rate_loop('f2000000-0000-0000-0000-000000000001', 5, '{on_time,on_time,friendly}', '  Lovely and quick  ')->>'rated')::boolean, 'the sender rates the driver');
select t.assert(t.raises($$select public.rate_loop('f2000000-0000-0000-0000-000000000001', 1, '{}', null)$$, 'already_rated'), 'a second rating of the same loop is refused');
select t.assert((select ratee_id = 'rt-driver' and tags = '{friendly,on_time}' and comment = 'Lovely and quick' from public.loop_ratings where rater_id = 'rt-sender'), 'the ratee is the other party, tags are de-duplicated and the comment trimmed');
select t.as_user('rt-driver');
select t.assert((select count(*) from public.loop_ratings) = 1, 'the ratee can read the rating about them');
select t.assert((public.rate_loop('f2000000-0000-0000-0000-000000000001', 4, '{careful_handling}', null)->>'rated')::boolean, 'the driver rates the sender');
select t.assert(t.raises($$insert into public.loop_ratings (request_id, rater_id, ratee_id, stars) values ('f2000000-0000-0000-0000-000000000001', 'rt-driver', 'rt-sender', 1)$$, 'permission denied'), 'clients cannot write ratings directly');
select t.as_user('rt-rival');
select t.assert((select count(*) from public.loop_ratings) = 0, 'a rival reads no ratings');

-- 4. Rating window --------------------------------------------------------------------------------------------------------------------------
reset role;
update public.delivery_requests set delivered_at = now() - interval '15 days' where id = 'f2000000-0000-0000-0000-000000000001';
delete from public.loop_ratings where rater_id = 'rt-driver';
select t.as_user('rt-driver');
select t.assert(t.raises($$select public.rate_loop('f2000000-0000-0000-0000-000000000001', 4, '{}', null)$$, 'rating_window_closed'), 'ratings close after 14 days');
reset role;
update public.delivery_requests set delivered_at = now() where id = 'f2000000-0000-0000-0000-000000000001';

-- 5. Trust summary: visibility, the 3-rating threshold and counts -----------------------------------------------------------------------
select t.as_user('rt-sender');
select public.trust_summary('rt-driver')::text as d1 \gset
select t.assert((:'d1'::jsonb->>'rating_count')::int = 1 and (:'d1'::jsonb->'average_stars') = 'null'::jsonb, 'one rating shows a count but no average');
select t.assert((:'d1'::jsonb->>'loops_completed')::int = 1, 'the completed loop counts');
select t.assert((public.trust_summary('rt-sender')->>'loops_completed')::int = 1, 'a business reads its own summary');
select t.as_user('rt-rival');
select t.assert(t.raises($$select public.trust_summary('rt-driver')$$, 'not_visible'), 'a business with no shared loop cannot read another''s trust');
select t.assert((public.trust_summary('rt-rival')->>'loops_completed')::int = 0, 'but can read its own');
reset role;
insert into public.loop_ratings (request_id, rater_id, ratee_id, stars, tags) values
  ('f2000000-0000-0000-0000-000000000001', 'rt-rival', 'rt-driver', 4, '{on_time}');
insert into public.producer_profiles (user_id, business_name, vehicle_type) values ('rt-x', 'SYNTHETIC rt x', 'ambient_van');
insert into public.delivery_requests (id, owner_id, pickup, dropoff, payload_kg, handling_note, cargo_profile) values
  ('f2000000-0000-0000-0000-000000000002', 'rt-x', 'SRID=4326;POINT(-95.390 29.7625)', 'SRID=4326;POINT(-95.350 29.7725)', 5, 'SYNTHETIC', '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]'),
  ('f2000000-0000-0000-0000-000000000003', 'rt-x', 'SRID=4326;POINT(-95.390 29.7625)', 'SRID=4326;POINT(-95.350 29.7725)', 5, 'SYNTHETIC', '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]');
insert into public.loop_ratings (request_id, rater_id, ratee_id, stars, tags) values
  ('f2000000-0000-0000-0000-000000000002', 'rt-x', 'rt-driver', 5, '{on_time}'),
  ('f2000000-0000-0000-0000-000000000003', 'rt-x', 'rt-driver', 3, '{late}');
select t.as_user('rt-sender');
select public.trust_summary('rt-driver')::text as d2 \gset
select t.assert((:'d2'::jsonb->>'rating_count')::int = 4 and (:'d2'::jsonb->>'average_stars')::numeric = 4.3, 'from three ratings the average is shown (5,4,5,3 averages 4.3)');
select t.assert((:'d2'::jsonb->'top_tags') = '["on_time"]'::jsonb, 'only positive tags that recur appear (late never does)');

-- 5b. Counterparty trust, by loop, with no identity -------------------------------------------------------------------------------------------
select t.as_user('rt-sender');
select public.counterparty_trust('f2000000-0000-0000-0000-000000000001')::text as cp \gset
select t.assert((:'cp'::jsonb->>'role') = 'driver' and (:'cp'::jsonb#>>'{trust,rating_count}')::int = 4 and not (:'cp' like '%rt-driver%') and not (:'cp' like '%SYNTHETIC%'), 'the sender sees the driver''s trust facts but not who they are');
select t.as_user('rt-rival');
select t.assert(t.raises($$select public.counterparty_trust('f2000000-0000-0000-0000-000000000001')$$, 'not_a_party'), 'a stranger cannot ask about a loop');
select t.as_user('rt-x');
select t.assert(t.raises($$select public.counterparty_trust('f2000000-0000-0000-0000-000000000002')$$, 'no_counterparty'), 'a loop with no matched leg has no counterparty');
-- 6. Erasure removes ratings in both directions ----------------------------------------------------------------------------------------
reset role;
set role service_role;
select public.erase_account_data('rt-x');
reset role;
select t.assert((select count(*) from public.loop_ratings where rater_id = 'rt-x' or ratee_id = 'rt-x') = 0, 'erasing an account removes the ratings it gave');
rollback;
select 'ALL RATING SQL TESTS PASSED';
