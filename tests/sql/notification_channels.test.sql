-- Notification channels and dispatch tests (email verification, Web Push registration, per-channel delivery tracking). Rolled back.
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
  ('ch-user', 'SYNTHETIC channel user', 'ambient_van'), ('ch-other', 'SYNTHETIC channel other', 'ambient_van'), ('ch-rival', 'SYNTHETIC channel rival', 'ambient_van');

-- 1. Email registration and verification --------------------------------------------------------------------------------------
select t.as_user('ch-user');
select t.assert(t.raises($$select public.register_email_channel('not-an-email')$$, 'invalid_email'), 'a malformed email is rejected');
select t.assert(t.raises($$select public.register_email_channel('a@b,c@d.example')$$, 'invalid_email'), 'a list of addresses is rejected');
select t.assert(t.raises($$select public.register_email_channel(repeat('x', 300) || '@example.com')$$, 'invalid_email'), 'an overlong email is rejected');
select public.register_email_channel('  Owner@Example.COM ') as email_channel \gset
select t.assert((select count(*) = 1 and bool_and(verified_at is null) and bool_and(address = 'owner@example.com') from public.notification_channels), 'a normalised, unverified email channel is created');
select t.assert(t.raises($$select public.register_email_channel('owner@example.com')$$, 'verification_recently_requested'), 'verification requests are rate limited');
select t.assert(t.raises($$select p256dh from public.notification_channels$$, 'permission denied'), 'push keys are not readable by clients');
select t.assert(t.raises($$insert into public.notification_channels(user_id, channel, address) values ('ch-user', 'email', 'x@y.zz')$$, 'permission denied'), 'channels cannot be written directly');
select t.assert(t.raises($$select * from private.channel_verifications$$, 'permission denied'), 'verification tokens are private');
select t.as_user('ch-other');
select t.assert((select count(*) from public.notification_channels) = 0, 'other businesses cannot see my channels');
select t.as_user(null);
select t.assert(t.raises($$select public.register_email_channel('anon@example.com')$$, 'permission denied'), 'visitors cannot register channels');

select t.as_user('ch-user');
select t.assert(t.raises($$select public.claim_channel_verifications(5)$$, 'permission denied'), 'only the dispatcher can claim verifications');
reset role;
set role service_role;
select channel_id, address, token from public.claim_channel_verifications(5) \gset v_
select t.assert(:'v_address' = 'owner@example.com' and :'v_token' ~ '^[0-9a-f]{64}$', 'the dispatcher receives the address and a 256-bit token');
select t.assert((select count(*) from public.claim_channel_verifications(5)) = 0, 'a verification is claimed once');
reset role;
select t.assert((select count(*) from private.channel_verifications where token_hash = :'v_token') = 0, 'only a hash of the token is stored');
select t.as_user('ch-other');
select t.assert(not public.confirm_notification_channel(:'v_token'), 'another user cannot use my token');
select t.as_user('ch-user');
select t.assert(not public.confirm_notification_channel(repeat('0', 64)) and not public.confirm_notification_channel('bad'), 'wrong and malformed tokens fail quietly');
select t.assert(public.confirm_notification_channel(:'v_token'), 'the owner confirms with the emailed token');
select t.assert((select verified_at is not null from public.notification_channels where id = :'email_channel'::uuid), 'the channel is verified');
select t.assert(not public.confirm_notification_channel(:'v_token'), 'a token works once');

-- expired and failed verifications
select public.register_email_channel('late@example.com') as late_channel \gset
reset role;
set role service_role;
select token as late_token from public.claim_channel_verifications(5) \gset
reset role;
update private.channel_verifications set expires_at = now() - interval '1 minute' where channel_id = :'late_channel'::uuid;
select t.as_user('ch-user');
select t.assert(not public.confirm_notification_channel(:'late_token'), 'an expired token fails');
reset role;
set role service_role;
select public.release_channel_verification(:'late_channel'::uuid);
select t.assert((select count(*) from public.claim_channel_verifications(5) where channel_id = :'late_channel'::uuid) = 1, 'a released verification can be claimed again');
select public.release_channel_verification(:'late_channel'::uuid);
select public.claim_channel_verifications(5);
select public.release_channel_verification(:'late_channel'::uuid);
reset role;
select t.assert((select not enabled and disabled_reason = 'verification_failed' from public.notification_channels where id = :'late_channel'::uuid), 'three failed sends disable the channel');

-- 2. Web Push registration ----------------------------------------------------------------------------------------------------
select t.as_user('ch-user');
select t.assert(t.raises($$select public.register_push_channel('http://push.example/endpoint', repeat('a', 30), repeat('b', 12))$$, 'invalid_push_endpoint'), 'a non-HTTPS endpoint is rejected');
select t.assert(t.raises($$select public.register_push_channel('https://push.example/e', 'short', repeat('b', 12))$$, 'invalid_push_keys'), 'malformed keys are rejected');
select public.register_push_channel('https://push.example/endpoint-1', repeat('a', 30), repeat('b', 12)) as push_channel \gset
select t.assert((select verified_at is not null and enabled from public.notification_channels where id = :'push_channel'::uuid), 'a push subscription is usable immediately');
select t.assert(public.register_push_channel('https://push.example/endpoint-1', repeat('c', 30), repeat('d', 12)) = :'push_channel'::uuid, 're-registering the same endpoint updates it in place');
reset role;
select t.assert((select p256dh = repeat('c', 30) from public.notification_channels where id = :'push_channel'::uuid), 'the refreshed keys were stored');

-- 3. Dispatch with per-channel delivery tracking ---------------------------------------------------------------------------------
select t.as_user('ch-user');
select public.request_test_notification() as n1 \gset
select t.assert(t.raises($$select public.request_test_notification()$$, 'test_recently_sent'), 'test notifications are rate limited');
select t.assert((select count(*) from public.notifications where kind = 'test') = 1, 'the test notification is in the inbox');
reset role;
set role service_role;
select public.claim_notification_batch(10) as batch \gset
select t.assert(jsonb_array_length(:'batch'::jsonb) = 1 and jsonb_array_length(:'batch'::jsonb->0->'channels') = 2, 'the batch carries the notification with its two verified channels');
select t.assert(:'batch'::jsonb->0->>'kind' = 'test' and :'batch'::jsonb::text !~* 'latitude|longitude|handling_note|pickup_latitude', 'the batch holds only the inbox payload');
select t.assert((select string_agg(c->>'channel', ',' order by c->>'channel') from jsonb_array_elements(:'batch'::jsonb->0->'channels') c) = 'email,web_push', 'one email and one push target');
select t.assert((select bool_or(c->>'p256dh' is not null and c->>'auth_secret' is not null) from jsonb_array_elements(:'batch'::jsonb->0->'channels') c where c->>'channel' = 'web_push'), 'the dispatcher receives the push keys');
select public.record_notification_delivery(:'n1'::uuid, :'email_channel'::uuid, 'sent');
select t.assert((select count(*) = 1 and (min(c->>'channel')) = 'web_push' from jsonb_array_elements((public.claim_notification_batch(10))->0->'channels') c), 'after the email is sent only the push channel is retried');
select public.record_notification_delivery(:'n1'::uuid, :'push_channel'::uuid, 'retry', 'push service busy');
reset role;
select t.assert((select dispatched_at is null from public.notifications where id = :'n1'::uuid), 'a transient failure leaves the notification pending');
set role service_role;
select t.assert((select count(*) from jsonb_array_elements((public.claim_notification_batch(10))->0->'channels')) = 1, 'the failed channel is offered again');
select public.record_notification_delivery(:'n1'::uuid, :'push_channel'::uuid, 'sent');
reset role;
select t.assert((select dispatched_at is not null from public.notifications where id = :'n1'::uuid), 'all channels sent: the notification is complete');
select t.assert((select count(*) from private.notification_deliveries where notification_id = :'n1'::uuid and status = 'sent') = 2, 'each channel has exactly one sent record');
select t.assert((select last_delivered_at is not null from public.notification_channels where id = :'email_channel'::uuid), 'channels record their last delivery');
set role service_role;
select t.assert(jsonb_array_length(public.claim_notification_batch(10)) = 0, 'a completed notification is never claimed again');
select t.assert(t.raises(format($$select public.record_notification_delivery('%s','%s','teleported')$$, :'n1', :'push_channel'), 'bad_outcome'), 'unknown outcomes are rejected');
reset role;

-- a repeat 'sent' never regresses to retry
set role service_role;
select public.record_notification_delivery(:'n1'::uuid, :'email_channel'::uuid, 'retry', 'late duplicate');
reset role;
select t.assert((select status = 'sent' from private.notification_deliveries where notification_id = :'n1'::uuid and channel_id = :'email_channel'::uuid), 'a sent delivery is never downgraded');

-- 4. Gone endpoints, disabled channels and users without channels ---------------------------------------------------------------
update public.notifications set created_at = created_at - interval '2 minutes' where id = :'n1'::uuid;
select t.as_user('ch-user');
select public.request_test_notification() as n2 \gset
reset role;
set role service_role;
select public.record_notification_delivery(:'n2'::uuid, :'email_channel'::uuid, 'sent');
select public.record_notification_delivery(:'n2'::uuid, :'push_channel'::uuid, 'gone', 'HTTP 410');
reset role;
select t.assert((select not enabled and disabled_reason = 'endpoint_gone' from public.notification_channels where id = :'push_channel'::uuid), 'a gone push endpoint is disabled');
select t.assert((select dispatched_at is not null from public.notifications where id = :'n2'::uuid), 'a notification completes once every remaining channel has it');
select t.as_user('ch-user');
select t.assert(public.set_notification_channel_enabled(:'push_channel'::uuid, true), 'the user can re-enable a channel');
select t.assert(public.set_notification_channel_enabled(:'push_channel'::uuid, false), 'the user can disable a channel');
select t.as_user('ch-other');
select t.assert(t.raises(format($$select public.set_notification_channel_enabled('%s', true)$$, :'push_channel'), 'channel_not_found'), 'others cannot toggle my channels');
select t.assert(not public.remove_notification_channel(:'push_channel'::uuid), 'others cannot remove my channels');
select public.request_test_notification() as n3 \gset
reset role;
set role service_role;
select t.assert(jsonb_array_length(public.claim_notification_batch(10)) = 0, 'a user without channels generates no dispatch work');
reset role;
select t.assert((select dispatched_at is not null from public.notifications where id = :'n3'::uuid), 'their notification is closed as inbox-only');
select t.assert(t.raises(format($$select public.record_notification_delivery('%s','%s','sent')$$, :'n3', :'email_channel'), 'unknown_delivery'), 'a delivery cannot be recorded to someone else''s channel');

-- retry cap
insert into public.notifications(id, recipient_id, kind, dispatch_attempts) values ('50000000-0000-0000-0000-0000000000f1', 'ch-user', 'test', 5);
select t.as_user('ch-user');
select t.assert(public.remove_notification_channel(:'push_channel'::uuid), 'the owner removes a channel');
reset role;
set role service_role;
select t.assert(jsonb_array_length(public.claim_notification_batch(10)) = 0, 'notifications at the retry cap are not claimed');
reset role;

-- 5. Channel limit and housekeeping ---------------------------------------------------------------------------------------------
select t.as_user('ch-rival');
select public.register_push_channel('https://push.example/r' || n, repeat('a', 30), repeat('b', 12)) from generate_series(1, 5) n;
select t.assert(t.raises($$select public.register_push_channel('https://push.example/r6', repeat('a', 30), repeat('b', 12))$$, 'channel_limit_reached'), 'at most five channels per user');
reset role;
insert into public.notification_channels(id, user_id, channel, address) values ('50000000-0000-0000-0000-0000000000c1', 'ch-other', 'email', 'stale@example.com');
insert into private.channel_verifications(channel_id, requested_at) values ('50000000-0000-0000-0000-0000000000c1', now() - interval '8 days');
set role service_role;
select public.refresh_ledger_rollups();
reset role;
select t.assert((select count(*) from private.channel_verifications where channel_id = '50000000-0000-0000-0000-0000000000c1') = 0, 'stale unsent verification requests are purged nightly');
rollback;

drop schema t cascade;
select 'ALL CHANNEL SQL TESTS PASSED' as result;
