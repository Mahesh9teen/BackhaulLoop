-- AI photo check storage tests (party-only context, server-only writes, daily cap, retention). Rolled back.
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
  ('ai-sender', 'SYNTHETIC ai sender', 'ambient_van'), ('ai-driver', 'SYNTHETIC ai driver', 'ambient_van'), ('ai-rival', 'SYNTHETIC ai rival', 'ambient_van');
insert into public.return_legs (id, owner_id, route, max_detour_meters, capacity_kg, cargo_profile, depart_at) values
  ('60000000-0000-0000-0000-0000000000a1', 'ai-driver', 'SRID=4326;LINESTRING(-95.40 29.76, -95.36 29.77, -95.32 29.78)', 800, 100, '[0.3,0.6,0.6,0.6,0.3,0.2,0.5,0.4]', now() + interval '1 hour');
insert into public.delivery_requests (id, owner_id, pickup, dropoff, payload_kg, handling_note, cargo_profile) values
  ('60000000-0000-0000-0000-0000000000b1', 'ai-sender', 'SRID=4326;POINT(-95.390 29.7625)', 'SRID=4326;POINT(-95.350 29.7725)', 10, 'SYNTHETIC keep upright', '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]');

select t.as_user('ai-sender');
select public.propose_loop('60000000-0000-0000-0000-0000000000b1', '60000000-0000-0000-0000-0000000000a1');
select public.accept_loop('60000000-0000-0000-0000-0000000000b1');
select t.as_user('ai-driver');
select public.accept_loop('60000000-0000-0000-0000-0000000000b1');

-- 1. Context: parties only, no photo yet -----------------------------------------------------------------------------------------
select t.assert((public.ai_photo_context('60000000-0000-0000-0000-0000000000b1', 'pickup')->>'actor_id') = 'ai-driver' and (public.ai_photo_context('60000000-0000-0000-0000-0000000000b1', 'pickup')->'key') = 'null'::jsonb, 'the driver gets a context; no photo is recorded yet');
select t.as_user('ai-sender');
select t.assert((public.ai_photo_context('60000000-0000-0000-0000-0000000000b1', 'pickup')->>'handling_note') = 'SYNTHETIC keep upright' and (public.ai_photo_context('60000000-0000-0000-0000-0000000000b1', 'pickup')->>'daily_limit')::int = 30, 'the sender gets the declared note and the daily limit');
select t.assert(t.raises($$select public.ai_photo_context('60000000-0000-0000-0000-0000000000b1', 'thumbnail')$$, 'bad_stage'), 'unknown stages are rejected');
select t.as_user('ai-rival');
select t.assert(t.raises($$select public.ai_photo_context('60000000-0000-0000-0000-0000000000b1', 'pickup')$$, 'unlocked_party_required'), 'a rival gets no context');
select t.as_user(null);
select t.assert(t.raises($$select public.ai_photo_context('60000000-0000-0000-0000-0000000000b1', 'pickup')$$, 'permission denied'), 'visitors get no context');

-- 2. Verdicts are written only by the server, for a photo that is actually recorded -----------------------------------------------
select t.as_user('ai-driver');
select public.record_handoff('60000000-0000-0000-0000-0000000000b1', 'pickup', 'handoffs/60000000-0000-0000-0000-0000000000b1/pickup-a.png');
select t.assert(t.raises($$select public.record_ai_photo_check('60000000-0000-0000-0000-0000000000b1', 'pickup', 'handoffs/60000000-0000-0000-0000-0000000000b1/pickup-a.png', 'ai-driver', '{"summary":"forged"}', 'model')$$, 'permission denied'), 'clients cannot write verdicts');
select t.assert(t.raises($$insert into public.ai_photo_checks(request_id, stage, photo_key, verdict, model_id, actor_id) values ('60000000-0000-0000-0000-0000000000b1', 'pickup', 'k', '{}', 'm', 'ai-driver')$$, 'permission denied'), 'clients cannot insert verdict rows');
reset role;
set role service_role;
select t.assert(t.raises($$select public.record_ai_photo_check('60000000-0000-0000-0000-0000000000b1', 'pickup', 'handoffs/60000000-0000-0000-0000-0000000000b1/pickup-OTHER.png', 'ai-driver', '{"summary":"x"}', 'model')$$, 'photo_not_recorded'), 'a verdict must be for the recorded photo');
select t.assert(t.raises($$select public.record_ai_photo_check('60000000-0000-0000-0000-0000000000b1', 'pickup', 'handoffs/60000000-0000-0000-0000-0000000000b1/pickup-a.png', 'ai-rival', '{"summary":"x"}', 'model')$$, 'unlocked_party_required'), 'a verdict cannot be recorded for a stranger');
select t.assert(t.raises($$select public.record_ai_photo_check('60000000-0000-0000-0000-0000000000b1', 'delivery', 'handoffs/60000000-0000-0000-0000-0000000000b1/delivery-a.png', 'ai-driver', '{"summary":"x"}', 'model')$$, 'photo_not_recorded'), 'a stage with no photo cannot be checked');
select t.assert(t.raises($$select public.record_ai_photo_check('60000000-0000-0000-0000-0000000000b1', 'pickup', 'handoffs/60000000-0000-0000-0000-0000000000b1/pickup-a.png', 'ai-driver', '[1]', 'model')$$, 'bad_verdict'), 'only a JSON object is accepted');
select t.assert(t.raises(format($$select public.record_ai_photo_check('60000000-0000-0000-0000-0000000000b1', 'pickup', 'handoffs/60000000-0000-0000-0000-0000000000b1/pickup-a.png', 'ai-driver', '{"summary":"%s"}', 'model')$$, repeat('x', 5000)), 'ai_photo_checks_verdict_check'), 'oversized verdicts are rejected');
select public.record_ai_photo_check('60000000-0000-0000-0000-0000000000b1', 'pickup', 'handoffs/60000000-0000-0000-0000-0000000000b1/pickup-a.png', 'ai-driver', '{"goodsVisible":"yes","summary":"Crates visible"}', 'test-model');
select public.record_ai_photo_check('60000000-0000-0000-0000-0000000000b1', 'pickup', 'handoffs/60000000-0000-0000-0000-0000000000b1/pickup-a.png', 'ai-sender', '{"summary":"second opinion"}', 'test-model');
reset role;
select t.assert((select count(*) from public.ai_photo_checks) = 1 and (select verdict->>'summary' from public.ai_photo_checks) = 'Crates visible', 'one verdict per recorded photo; a repeat does not overwrite it');

-- 3. Both parties read it; nobody else does -----------------------------------------------------------------------------------
select t.as_user('ai-sender');
select t.assert((select count(*) from public.ai_photo_checks) = 1, 'the sender reads the verdict');
select t.assert((public.ai_photo_context('60000000-0000-0000-0000-0000000000b1', 'pickup')#>>'{cached,verdict,goodsVisible}') = 'yes' and (public.ai_photo_context('60000000-0000-0000-0000-0000000000b1', 'pickup')#>>'{cached,model_id}') = 'test-model', 'the context returns the cached verdict so no second model call is needed');
select t.as_user('ai-driver');
select t.assert((select count(*) from public.ai_photo_checks) = 1, 'the driver reads the verdict');
select t.assert(t.raises($$update public.ai_photo_checks set verdict = '{}'$$, 'permission denied') and t.raises($$delete from public.ai_photo_checks$$, 'permission denied'), 'verdicts cannot be edited or deleted by clients');
select t.as_user('ai-rival');
select t.assert((select count(*) from public.ai_photo_checks) = 0, 'a rival reads no verdicts');

-- 4. A replaced photo needs a new check ------------------------------------------------------------------------------------------
reset role;
update public.delivery_requests set handoff_pickup_key = 'handoffs/60000000-0000-0000-0000-0000000000b1/pickup-b.png' where id = '60000000-0000-0000-0000-0000000000b1';
select t.as_user('ai-sender');
select t.assert((public.ai_photo_context('60000000-0000-0000-0000-0000000000b1', 'pickup')->'cached') = 'null'::jsonb, 'a different photo key has no cached verdict');
reset role;
update public.delivery_requests set handoff_pickup_key = 'handoffs/60000000-0000-0000-0000-0000000000b1/pickup-a.png' where id = '60000000-0000-0000-0000-0000000000b1';

-- 5. Daily cap per business -------------------------------------------------------------------------------------------------------
insert into public.ai_photo_checks(request_id, stage, photo_key, verdict, model_id, actor_id)
  select '60000000-0000-0000-0000-0000000000b1', 'pickup', 'filler-' || n, '{}', 'm', 'ai-driver' from generate_series(1, 28) n;
select t.as_user('ai-driver');
select t.assert((public.ai_photo_context('60000000-0000-0000-0000-0000000000b1', 'pickup')->>'used_today')::int = 29, 'the context reports checks used today');
select public.record_handoff('60000000-0000-0000-0000-0000000000b1', 'delivery', 'handoffs/60000000-0000-0000-0000-0000000000b1/delivery-a.png');
reset role;
set role service_role;
select public.record_ai_photo_check('60000000-0000-0000-0000-0000000000b1', 'delivery', 'handoffs/60000000-0000-0000-0000-0000000000b1/delivery-a.png', 'ai-driver', '{"summary":"30th check"}', 'm');
select t.assert(t.raises($$select public.record_ai_photo_check('60000000-0000-0000-0000-0000000000b1', 'pickup', 'handoffs/60000000-0000-0000-0000-0000000000b1/pickup-a.png', 'ai-driver', '{"summary":"31st"}', 'm')$$, 'ai_daily_limit'), 'the 31st check in 24 hours is refused');
select public.record_ai_photo_check('60000000-0000-0000-0000-0000000000b1', 'delivery', 'handoffs/60000000-0000-0000-0000-0000000000b1/delivery-a.png', 'ai-sender', '{"summary":"sender allowance"}', 'm');
reset role;
select t.assert((select count(*) from public.ai_photo_checks where actor_id = 'ai-driver') = 30, 'the driver stopped at exactly the daily limit');
select t.as_user('ai-driver');
select t.assert((public.ai_photo_context('60000000-0000-0000-0000-0000000000b1', 'pickup')->>'used_today')::int = 30, 'the context now reports the full allowance');
reset role;
-- 6. Retention ----------------------------------------------------------------------------------------------------------------------
update public.ai_photo_checks set created_at = now() - interval '100 days' where actor_id = 'ai-driver';
set role service_role;
select public.refresh_ledger_rollups();
reset role;
select t.assert((select count(*) from public.ai_photo_checks) = 0, 'old verdicts are purged nightly');
rollback;

drop schema t cascade;
select 'ALL AI SQL TESTS PASSED' as result;
