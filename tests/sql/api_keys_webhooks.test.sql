-- API key and webhook tests: keys are stored hashed and never readable, limited, revocable and expiring; the server-only API functions
-- return only the owner's data; webhooks validate their URL, return the secret once and never expose it. Rolled back.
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
  ('ak-a', 'SYNTHETIC ak a', 'ambient_van'), ('ak-b', 'SYNTHETIC ak b', 'ambient_van');
insert into public.return_legs (id, owner_id, route, max_detour_meters, capacity_kg, cargo_profile, depart_at, status) values
  ('fa000000-0000-0000-0000-0000000000a1', 'ak-b', 'SRID=4326;LINESTRING(-122.68 45.508, -122.61 45.512)', 800, 100, '[0.3,0.6,0.6,0.6,0.3,0.2,0.5,0.4]', now() + interval '1 day', 'closed');
insert into public.delivery_requests (id, owner_id, pickup, dropoff, payload_kg, handling_note, cargo_profile, matched_leg_id, sender_accepted, driver_accepted, handshake_status, accepted_at, delivered_at, loop_price_usd)
values ('fb000000-0000-0000-0000-000000000001', 'ak-a', 'SRID=4326;POINT(-122.680757 45.507986)', 'SRID=4326;POINT(-122.610201 45.512483)', 10, 'SYNTHETIC secret note', '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]',
        'fa000000-0000-0000-0000-0000000000a1', true, true, 'delivered', now() - interval '2 hours', now() - interval '1 hour', 12.5),
       ('fb000000-0000-0000-0000-000000000002', 'ak-b', 'SRID=4326;POINT(-122.680757 45.507986)', 'SRID=4326;POINT(-122.610201 45.512483)', 5, 'SYNTHETIC other', '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]',
        null, false, false, 'pending', null, null, null);
insert into public.savings_ledger (business_id, request_id, role, amount_usd, empty_km_cut, co2_kg) values ('ak-a', 'fb000000-0000-0000-0000-000000000001', 'sender', 4.2, 1.5, 0.3);

-- 1. Registering and listing keys -------------------------------------------------------------------------------------------------------------------
select t.as_user('ak-a');
select t.assert(t.raises($$select public.register_api_key('   ', 'bhl_live_Ab12', repeat('a', 64))$$, 'api_keys_name_check'), 'a blank name is refused');
select t.assert(t.raises($$select public.register_api_key('CI', 'secretprefix', repeat('a', 64))$$, 'api_keys_prefix_check'), 'a malformed prefix is refused');
select t.assert(t.raises($$select public.register_api_key('CI', 'bhl_live_Ab12', 'not-a-hash')$$, 'api_keys_key_hash_check'), 'only a SHA-256 hash is accepted');
select t.assert(t.raises($$select public.register_api_key('CI', 'bhl_live_Ab12', repeat('a', 64), 5000)$$, 'invalid_expiry'), 'an expiry beyond two years is refused');
select public.register_api_key('  Accounting sync ', 'bhl_live_Ab12', repeat('a', 64)) as key_id \gset
select t.assert((select name = 'Accounting sync' and prefix = 'bhl_live_Ab12' from public.api_keys where id = :'key_id'), 'the key is stored with its trimmed name and display prefix');
select t.assert(t.raises($$select key_hash from public.api_keys$$, 'permission denied'), 'the hash is not readable by clients');
select t.assert(t.raises($$select public.register_api_key('dup', 'bhl_live_Zz99', repeat('a', 64))$$, 'api_keys_key_hash_key'), 'the same key cannot be registered twice');
select t.as_user('ak-b');
select t.assert((select count(*) from public.api_keys) = 0, 'a rival sees no keys');
select t.assert(public.revoke_api_key(:'key_id') = false, 'a rival cannot revoke someone else''s key');
select t.as_user(null);
select t.assert(t.raises($$select public.register_api_key('x', 'bhl_live_Ab12', repeat('b', 64))$$, 'permission denied'), 'anonymous callers cannot register keys');

-- 2. Five active keys at most ----------------------------------------------------------------------------------------------------------------------------
select t.as_user('ak-a');
select public.register_api_key('k' || g, 'bhl_live_Q' || lpad(g::text, 3, '0'), md5(g::text) || md5(g::text || 'x')) from generate_series(1, 4) g;
select t.assert(t.raises($$select public.register_api_key('sixth', 'bhl_live_Zzzz', repeat('c', 64))$$, 'too_many_keys'), 'five active keys is the cap');
select t.assert(public.revoke_api_key(:'key_id'), 'the owner revokes a key');
select t.assert(public.register_api_key('replacement', 'bhl_live_Rrrr', repeat('d', 64)) is not null, 'revoking frees a slot');

-- 3. Server-only authentication ---------------------------------------------------------------------------------------------------------------------------
select t.assert(t.raises(format($$select public.api_authenticate(%L)$$, repeat('d', 64)), 'permission denied'), 'clients cannot authenticate keys');
select t.assert(t.raises($$select public.api_list_loops('ak-a')$$, 'permission denied'), 'nor read the API data functions');
reset role;
set role service_role;
select t.assert(public.api_authenticate(repeat('d', 64)) = 'ak-a', 'a live key resolves to its owner');
select t.assert(public.api_authenticate(repeat('a', 64)) is null, 'a revoked key resolves to nobody');
select t.assert(public.api_authenticate(repeat('9', 64)) is null, 'an unknown key resolves to nobody');
reset role;
select t.assert((select last_used_at is not null from public.api_keys where key_hash = repeat('d', 64)), 'use is recorded');
update public.api_keys set expires_at = now() - interval '1 minute' where key_hash = repeat('d', 64);
set role service_role;
select t.assert(public.api_authenticate(repeat('d', 64)) is null, 'an expired key resolves to nobody');

-- 4. API data: the owner's, and only the owner's -------------------------------------------------------------------------------------------------------
select public.api_list_loops('ak-a')::text as loops_a \gset
select t.assert(jsonb_array_length(:'loops_a'::jsonb) = 1 and (:'loops_a'::jsonb#>>'{0,role}') = 'sender' and (:'loops_a'::jsonb#>>'{0,status}') = 'delivered', 'the sender sees their delivered loop');
select t.assert(not (:'loops_a' like '%secret note%') and not (:'loops_a' like '%pickup%') and not (:'loops_a' like '%ak-b%') and not (:'loops_a' like '%owner_id%'), 'no notes, coordinates or other business ids are exposed');
select public.api_list_loops('ak-b')::text as loops_b \gset
select t.assert(jsonb_array_length(:'loops_b'::jsonb) = 2 and exists (select 1 from jsonb_array_elements(:'loops_b'::jsonb) e where e->>'role' = 'driver'), 'the driver sees the loop they drove, plus their own request');
select t.assert(jsonb_array_length(public.api_list_loops('ak-b', 'pending')) = 1 and jsonb_array_length(public.api_list_loops('ak-b', 'delivered')) = 1, 'the status filter works');
select t.assert(jsonb_array_length(public.api_list_loops('ak-b', null, 1)) = 1, 'the limit works');
select t.assert(jsonb_array_length(public.api_list_loops('nobody')) = 0, 'an unknown owner has no loops');
-- Keyset paging: both of ak-b's loops share one created_at (one transaction), yet a page of one then the next page returns each exactly once.
select public.api_list_loops('ak-b', null, 1)->0 as page1 \gset
select t.assert(:'page1'::jsonb->>'id' is not null, 'the first page returns one loop');
select (public.api_list_loops('ak-b', null, 1, (:'page1'::jsonb->>'created_at')::timestamptz, (:'page1'::jsonb->>'id')::uuid)->0)->>'id' as page2_id \gset
select t.assert(:'page2_id' is not null and :'page2_id' <> (:'page1'::jsonb->>'id'), 'the next page returns the other loop even though the timestamps are identical');
select t.assert(jsonb_array_length(public.api_list_loops('ak-b', null, 1, (:'page1'::jsonb->>'created_at')::timestamptz, :'page2_id'::uuid)) = 0 or (public.api_list_loops('ak-b', null, 1, (:'page1'::jsonb->>'created_at')::timestamptz, :'page2_id'::uuid)->0)->>'id' not in (:'page1'::jsonb->>'id', :'page2_id'), 'paging past the last loop returns nothing already seen');
select t.assert((public.api_get_loop('ak-a', 'fb000000-0000-0000-0000-000000000001')->>'loop_price_usd')::numeric = 12.5, 'a single loop can be read by a party');
select t.assert(public.api_get_loop('ak-a', 'fb000000-0000-0000-0000-000000000002') is null, 'but not someone else''s loop');
select t.assert((public.api_ledger('ak-a')#>>'{0,saved_usd}')::numeric = 4.2 and jsonb_array_length(public.api_ledger('ak-b')) = 0, 'the ledger is per owner');
select t.assert(public.api_me('ak-a')->>'business_name' = 'SYNTHETIC ak a', 'the profile is readable');

-- 5. Webhooks -------------------------------------------------------------------------------------------------------------------------------------------------
reset role;
select t.as_user('ak-a');
select t.assert(t.raises($$select public.register_webhook('http://hooks.acme.io/x')$$, 'invalid_webhook_url'), 'plain http is refused');
select t.assert(t.raises($$select public.register_webhook('https://localhost/x')$$, 'invalid_webhook_url'), 'localhost is refused');
select t.assert(t.raises($$select public.register_webhook('https://127.0.0.1/x')$$, 'invalid_webhook_url'), 'an IP literal is refused');
select t.assert(t.raises($$select public.register_webhook('https://169.254.169.254/latest')$$, 'invalid_webhook_url'), 'the cloud metadata address is refused');
select t.assert(t.raises($$select public.register_webhook('https://user:pw@hooks.acme.io/x')$$, 'invalid_webhook_url'), 'credentials in the URL are refused');
select t.assert(t.raises($$select public.register_webhook('https://hooks.acme.io:8443/x')$$, 'invalid_webhook_url'), 'a custom port is refused');
select t.assert(t.raises($$select public.register_webhook('https://intranet/x')$$, 'invalid_webhook_url'), 'a single-label host is refused');
select t.assert(t.raises($$select public.register_webhook('https://db.internal/x')$$, 'invalid_webhook_url'), 'an .internal host is refused');
select t.assert(t.raises($$select public.register_webhook('https://[::1]/x')$$, 'invalid_webhook_url'), 'an IPv6 literal is refused');
select public.register_webhook(' https://hooks.acme.io/backhaul ')::text as hook \gset
select t.assert((:'hook'::jsonb->>'secret') like 'whsec_%' and length(:'hook'::jsonb->>'secret') = 70, 'a signing secret is returned once');
select t.assert((select address = 'https://hooks.acme.io/backhaul' and enabled and verified_at is not null from public.notification_channels where id = (:'hook'::jsonb->>'id')::uuid), 'the URL is trimmed and the channel is live');
select t.assert(t.raises($$select auth_secret from public.notification_channels$$, 'permission denied'), 'the secret is never readable by clients');
select t.assert(t.raises($$select public.register_webhook('https://hooks.acme.io/backhaul')$$, 'webhook_exists'), 'the same URL cannot be added twice');
select public.register_webhook('https://hooks.acme.io/two');
select public.register_webhook('https://hooks.acme.io/three');
select t.assert(t.raises($$select public.register_webhook('https://hooks.acme.io/four')$$, 'webhook_limit_reached'), 'three webhooks is the cap');
select public.rotate_webhook_secret((:'hook'::jsonb->>'id')::uuid) as new_secret \gset
select t.assert(:'new_secret' like 'whsec_%' and :'new_secret' <> (:'hook'::jsonb->>'secret'), 'rotating gives a new secret');
select t.as_user('ak-b');
select t.assert(t.raises(format($$select public.rotate_webhook_secret(%L)$$, :'hook'::jsonb->>'id'), 'webhook_not_found'), 'a rival cannot rotate someone else''s secret');
select t.assert((select count(*) from public.notification_channels) = 0, 'a rival sees no webhooks');

-- 6. Channel shape rules still hold for the old channels ------------------------------------------------------------------------------------------
reset role;
select t.assert(t.raises($$insert into public.notification_channels (user_id, channel, address, verified_at) values ('ak-a', 'webhook', 'https://x.acme.io/h', now())$$, 'notification_channels_shape_check'), 'a webhook needs a secret');
select t.assert(t.raises($$insert into public.notification_channels (user_id, channel, address, auth_secret) values ('ak-a', 'email', 'a@b.test', 'x')$$, 'notification_channels_shape_check'), 'an email channel still cannot carry a secret');

-- 7. Erasure ----------------------------------------------------------------------------------------------------------------------------------------------------
set role service_role;
select public.erase_account_data('ak-a');
reset role;
select t.assert((select count(*) from public.api_keys where owner_id = 'ak-a') = 0 and (select count(*) from public.notification_channels where user_id = 'ak-a') = 0, 'erasing removes keys and webhooks');
rollback;
select 'ALL API SQL TESTS PASSED';
