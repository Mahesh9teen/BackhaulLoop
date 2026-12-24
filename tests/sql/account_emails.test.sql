-- Account email tests: identity comes from the verified token, claims are server-only, the welcome email is once per account,
-- sign-in notices are throttled, a failed send can be released, and erasure removes the log. Rolled back.
\set ON_ERROR_STOP on
set search_path = "$user", public, extensions;

drop schema if exists t cascade;
create schema t;
grant usage on schema t to public;
create function t.as_user(uid text, mail text default null, verified boolean default null) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(uid, ''), false);
  perform set_config('request.jwt.claim.email', coalesce(mail, ''), false);
  perform set_config('request.jwt.claim.email_verified', coalesce(verified::text, ''), false);
  execute case when uid is null then 'set role anon' else 'set role authenticated' end;
end $$;
create function t.assert(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'ASSERTION FAILED: %', msg; end if; end $$;
create function t.raises(stmt text, needle text) returns boolean language plpgsql as $$
begin execute stmt; return false;
exception when others then return position(needle in sqlerrm) > 0; end $$;
grant execute on all functions in schema t to public;

begin;
insert into public.producer_profiles (user_id, business_name, vehicle_type) values ('em-a', 'SYNTHETIC em a', 'ambient_van');
insert into public.account_contacts (user_id, full_name, business_name, phone_e164, terms_accepted_at) values ('em-a', 'SYNTHETIC Alice', 'SYNTHETIC em a', '+15035550131', now());

-- 1. Identity -------------------------------------------------------------------------------------------------------------------------
select t.as_user('em-a', 'alice@bakery.test', true);
select public.my_account_identity()::text as ident \gset
select t.assert((:'ident'::jsonb->>'id') = 'em-a' and (:'ident'::jsonb->>'email') = 'alice@bakery.test' and (:'ident'::jsonb->>'email_verified') = 'true' and (:'ident'::jsonb->>'name') = 'SYNTHETIC Alice',
  'identity carries the token''s id, address, verification flag and saved name');
select t.as_user('em-a', 'alice@bakery.test', null);
select t.assert((public.my_account_identity()->>'email_verified') = 'false', 'a token without a verified flag counts as unverified');
select t.as_user(null);
select t.assert(t.raises($$select public.my_account_identity()$$, 'permission denied'), 'anonymous callers cannot read an identity');

-- 2. Claims are server-only ---------------------------------------------------------------------------------------------------------
select t.as_user('em-a', 'alice@bakery.test', true);
select t.assert(t.raises($$select public.claim_account_email('em-a', 'welcome')$$, 'permission denied'), 'signed-in clients cannot claim an email');
select t.assert(t.raises($$select public.release_account_email('em-a', 'welcome')$$, 'permission denied'), 'nor release one');
select t.assert(t.raises($$select * from private.account_emails$$, 'permission denied'), 'nor read the log');
reset role;
set role service_role;
select t.assert(t.raises($$select public.claim_account_email('', 'welcome')$$, 'user_required'), 'a user is required');
select t.assert(t.raises($$select public.claim_account_email('em-a', 'newsletter')$$, 'invalid_kind'), 'only known kinds can be claimed');

-- 3. Welcome once, sign-in throttled -----------------------------------------------------------------------------------------------
select t.assert(public.claim_account_email('em-a', 'welcome') is true, 'the first welcome is allowed');
select t.assert(public.claim_account_email('em-a', 'welcome') is false, 'a second welcome is refused');
select t.assert(public.claim_account_email('em-a', 'signin') is true, 'a sign-in notice is allowed');
select t.assert(public.claim_account_email('em-a', 'signin') is false, 'another within ten minutes is refused');
reset role;
update private.account_emails set sent_at = clock_timestamp() - interval '11 minutes' where kind = 'signin';
set role service_role;
select t.assert(public.claim_account_email('em-a', 'signin') is true, 'a sign-in notice is allowed again after ten minutes');
select t.assert(public.claim_account_email('em-b', 'welcome') is true, 'another account''s welcome is unaffected');

-- 4. Release after a failed send ------------------------------------------------------------------------------------------------------
select public.release_account_email('em-b', 'welcome');
select t.assert(public.claim_account_email('em-b', 'welcome') is true, 'a released welcome can be claimed again');

-- 5. Daily cap ----------------------------------------------------------------------------------------------------------------------------
reset role;
insert into private.account_emails (user_id, kind, sent_at) select 'em-c', 'signin', clock_timestamp() - (g || ' hours')::interval - interval '15 minutes' from generate_series(1, 20) g;
set role service_role;
select t.assert(public.claim_account_email('em-c', 'signin') is false, 'twenty emails in a day is the cap');
select t.assert(public.claim_account_email('em-c', 'welcome') is false, 'the cap applies to every kind');

-- 6. Erasure removes the log -------------------------------------------------------------------------------------------------------------
select public.erase_account_data('em-a');
reset role;
select t.assert((select count(*) from private.account_emails where user_id = 'em-a') = 0, 'erasing an account removes its email log');
select t.assert((select count(*) from private.account_emails where user_id = 'em-c') = 20, 'other accounts keep theirs');
rollback;
select 'ALL EMAIL SQL TESTS PASSED';
