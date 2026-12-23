-- Registration contact details and phone OTP tests: validation, owner-only access, server-only code issue, hashing, rate/attempt limits,
-- expiry, number change and one-verified-number-per-account. Rolled back.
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

-- 1. No contact yet ------------------------------------------------------------------------------------------------------------------
select t.as_user('ct-alice');
select t.assert(t.raises($$select public.phone_otp_target()$$, 'contact_required'), 'a phone target needs saved contact details');
select t.assert(t.raises($$select public.verify_phone_otp('123456')$$, 'contact_required'), 'verifying needs saved contact details');

-- 2. save_contact validates and normalises -------------------------------------------------------------------------------------------
select t.assert(t.raises($$select public.save_contact('Alice Baker', 'Hearth Bakery', '12345', 'both', 'bakery', 'Portland', true)$$, 'invalid_phone'), 'a number without a country code is refused');
select t.assert(t.raises($$select public.save_contact('Alice Baker', 'Hearth Bakery', '+0123456789', 'both', 'bakery', 'Portland', true)$$, 'invalid_phone'), 'a country code cannot start with 0');
select t.assert(t.raises($$select public.save_contact('Alice Baker', 'Hearth Bakery', '+1 503 555 0100', 'both', 'bakery', 'Portland', false)$$, 'terms_required'), 'first registration needs consent');
select t.assert(t.raises($$select public.save_contact('A', 'Hearth Bakery', '+15035550100', 'both', 'bakery', 'Portland', true)$$, 'full_name'), 'a one-letter name is refused');
select t.assert(t.raises($$select public.save_contact('Alice Baker', 'Hearth Bakery', '+15035550100', 'pilot', 'bakery', 'Portland', true)$$, 'work_role'), 'unknown work roles are refused');
select t.assert(t.raises($$select public.save_contact('Alice Baker', 'Hearth Bakery', '+15035550100', 'both', 'bank', 'Portland', true)$$, 'business_type'), 'unknown business types are refused');
select (public.save_contact('  Alice Baker ', ' Hearth Bakery ', '+1 (503) 555-0100', 'both', 'bakery', '  Portland ', true)->>'phone_e164') as saved_phone \gset
select t.assert(:'saved_phone' = '+15035550100', 'spaces, brackets and dashes are stripped');
select t.assert((select full_name = 'Alice Baker' and business_name = 'Hearth Bakery' and city = 'Portland' and phone_verified_at is null and terms_accepted_at is not null from public.account_contacts where user_id = 'ct-alice'), 'values are trimmed and the number starts unverified');
select t.assert((public.save_contact('Alice B', 'Hearth Bakery', '+15035550100', null, null, '', false)->>'phone_verified')::boolean = false, 'later edits need no new consent');
select t.assert((select work_role is null and business_type is null and city is null from public.account_contacts where user_id = 'ct-alice'), 'blank optional fields are stored as null');

-- 3. Clients cannot write the table or the verification flag directly ------------------------------------------------------------
select t.assert(t.raises($$insert into public.account_contacts(user_id, full_name, business_name, phone_e164, terms_accepted_at) values ('ct-alice', 'X Y', 'X Y', '+15035550100', now())$$, 'permission denied'), 'no direct inserts');
select t.assert(t.raises($$update public.account_contacts set phone_verified_at = now()$$, 'permission denied'), 'a client cannot mark its own number verified');
select t.assert(t.raises($$delete from public.account_contacts$$, 'permission denied'), 'no direct deletes');
select t.assert(t.raises($$select * from private.phone_otps$$, 'permission denied') and t.raises($$select * from private.phone_otp_sends$$, 'permission denied'), 'code storage is unreadable to clients');

-- 4. Only the owner reads a contact row ----------------------------------------------------------------------------------------------
select t.as_user('ct-bob');
select public.save_contact('Bob Driver', 'Bob Vans', '+15035550101', 'driver', 'farm', 'Salem', true) as _ \gset
select t.assert((select count(*) from public.account_contacts) = 1, 'an account reads only its own contact row');
select t.as_user('ct-rival');
select t.assert((select count(*) from public.account_contacts) = 0, 'a rival reads no contact details');
select t.as_user(null);
select t.assert(t.raises($$select * from public.account_contacts$$, 'permission denied'), 'visitors read no contact details');
select t.assert(t.raises($$select public.save_contact('A B', 'C D', '+15035550102', null, null, null, true)$$, 'permission denied'), 'visitors cannot register contacts');

-- 5. Codes are issued by the server only -----------------------------------------------------------------------------------------------
select t.as_user('ct-alice');
select t.assert((public.phone_otp_target()->>'phone_e164') = '+15035550100' and (public.phone_otp_target()->>'user_id') = 'ct-alice' and (public.phone_otp_target()->>'retry_after_seconds')::int = 0, 'the target is the caller''s own number, ready to send');
select t.assert(t.raises($$select public.issue_phone_otp('ct-alice', '123456')$$, 'permission denied'), 'a client cannot issue (or read) a code');
reset role;
set role service_role;
select t.assert(t.raises($$select public.issue_phone_otp('ct-alice', '12345')$$, 'bad_code'), 'only six digits are accepted');
select t.assert(t.raises($$select public.issue_phone_otp('ct-alice', 'abcdef')$$, 'bad_code'), 'digits only');
select t.assert(t.raises($$select public.issue_phone_otp('ct-nobody', '123456')$$, 'contact_required'), 'no code for an account without a number');
select public.issue_phone_otp('ct-alice', '123456') as _ \gset
select t.assert(t.raises($$select public.issue_phone_otp('ct-alice', '654321')$$, 'otp_rate_limited'), 'a second send within 30 seconds is refused');
reset role;
select t.assert((select code_hash ~ '^[0-9a-f]{64}$' and code_hash <> '123456' and position('123456' in code_hash || salt) = 0 from private.phone_otps where user_id = 'ct-alice'), 'only a salted hash is stored, never the code');
select t.assert((select expires_at > now() + interval '9 minutes' and expires_at <= clock_timestamp() + interval '10 minutes' from private.phone_otps where user_id = 'ct-alice'), 'a code lasts ten minutes');
select t.as_user('ct-alice');
select t.assert((public.phone_otp_target()->>'retry_after_seconds')::int > 0, 'the target tells the server how long to wait');

-- 6. Wrong codes are counted; five kill the code ---------------------------------------------------------------------------------------
select t.assert((public.verify_phone_otp('000000')->>'error') = 'invalid_code' and (public.verify_phone_otp('111111')->>'attempts_left')::int = 3, 'wrong codes report how many tries are left');
select t.assert((public.verify_phone_otp('abc')->>'error') = 'invalid_code', 'a malformed code counts as a wrong try');
select t.assert((public.verify_phone_otp('222222')->>'error') = 'invalid_code', 'fourth wrong try');
select t.assert((public.verify_phone_otp('333333')->>'error') = 'too_many_attempts', 'the fifth wrong try invalidates the code');
select t.assert((public.verify_phone_otp('123456')->>'error') = 'no_code', 'even the right code no longer works after lockout');
select t.assert((select not phone_verified_at is not null from public.account_contacts where user_id = 'ct-alice'), 'the number stayed unverified');

-- 7. A fresh code verifies; the same code cannot be reused -----------------------------------------------------------------------------
reset role;
update private.phone_otp_sends set sent_at = sent_at - interval '2 minutes';
set role service_role;
select public.issue_phone_otp('ct-alice', '482913') as _ \gset
select t.as_user('ct-alice');
select t.assert((public.verify_phone_otp(' 482913 ')->>'ok')::boolean, 'the right code verifies (surrounding spaces ignored)');
select t.assert((select phone_verified_at is not null from public.account_contacts where user_id = 'ct-alice'), 'the number is now verified');
select t.assert((public.verify_phone_otp('482913')->>'already')::boolean, 'verifying again is harmless');
reset role;
select t.assert((select count(*) from private.phone_otps where user_id = 'ct-alice') = 0, 'a used code is deleted');
set role service_role;
select t.assert(t.raises($$select public.issue_phone_otp('ct-alice', '111222')$$, 'already_verified'), 'no more codes once verified');
reset role;

-- 8. Expiry ------------------------------------------------------------------------------------------------------------------------------
set role service_role;
select public.issue_phone_otp('ct-bob', '135790') as _ \gset
reset role;
update private.phone_otps set expires_at = clock_timestamp() - interval '1 second' where user_id = 'ct-bob';
select t.as_user('ct-bob');
select t.assert((public.verify_phone_otp('135790')->>'error') = 'expired', 'an expired code is refused even when correct');
select t.assert((public.verify_phone_otp('135790')->>'error') = 'no_code', 'and it is removed');

-- 9. Send limits: five an hour, ten a day ----------------------------------------------------------------------------------------------
reset role;
delete from private.phone_otp_sends where user_id = 'ct-bob';
set role service_role;
do $$ begin
  for i in 1..5 loop
    perform public.issue_phone_otp('ct-bob', lpad(i::text, 6, '0'));
    reset role; update private.phone_otp_sends set sent_at = sent_at - interval '1 minute' where user_id = 'ct-bob'; set role service_role;
  end loop;
end $$;
select t.assert(t.raises($$select public.issue_phone_otp('ct-bob', '999999')$$, 'otp_rate_limited'), 'the sixth send within an hour is refused');
reset role;
update private.phone_otp_sends set sent_at = sent_at - interval '2 hours' where user_id = 'ct-bob';
set role service_role;
do $$ begin
  for i in 1..5 loop
    perform public.issue_phone_otp('ct-bob', lpad((i + 10)::text, 6, '0'));
    reset role; update private.phone_otp_sends set sent_at = sent_at - interval '2 hours' where user_id = 'ct-bob'; set role service_role;
  end loop;
end $$;
select t.assert(t.raises($$select public.issue_phone_otp('ct-bob', '888888')$$, 'otp_rate_limited'), 'the eleventh send within a day is refused');
reset role;

-- 10. Changing the number clears verification and the pending code -----------------------------------------------------------------------
select t.as_user('ct-alice');
select t.assert((public.save_contact('Alice B', 'Hearth Bakery', '+1 503 555 0100', 'both', 'bakery', 'Portland', false)->>'phone_verified')::boolean, 'saving the same number keeps it verified');
select t.assert((public.save_contact('Alice B', 'Hearth Bakery', '+15035550177', 'both', 'bakery', 'Portland', false)->>'phone_verified')::boolean = false, 'a different number is unverified again');
reset role;
update private.phone_otp_sends set sent_at = sent_at - interval '2 minutes' where user_id = 'ct-alice';
set role service_role;
select public.issue_phone_otp('ct-alice', '246810') as _ \gset
reset role;
select t.as_user('ct-alice');
select public.save_contact('Alice B', 'Hearth Bakery', '+15035550188', 'both', 'bakery', 'Portland', false) as _ \gset
select t.assert((public.verify_phone_otp('246810')->>'error') = 'no_code', 'a code sent to the old number cannot verify the new one');

-- 11. One verified number per account ---------------------------------------------------------------------------------------------------
select public.save_contact('Alice B', 'Hearth Bakery', '+15035550100', 'both', 'bakery', 'Portland', false) as _ \gset
reset role;
update public.account_contacts set phone_verified_at = now() where user_id = 'ct-alice';
select t.as_user('ct-bob');
select public.save_contact('Bob Driver', 'Bob Vans', '+15035550100', 'driver', 'farm', 'Salem', false) as _ \gset
reset role;
delete from private.phone_otp_sends where user_id = 'ct-bob';
set role service_role;
select public.issue_phone_otp('ct-bob', '314159') as _ \gset
select t.as_user('ct-bob');
select t.assert((public.verify_phone_otp('314159')->>'error') = 'phone_in_use', 'a number already verified by another account cannot be claimed');
select t.assert((select phone_verified_at is null from public.account_contacts where user_id = 'ct-bob'), 'and stays unverified');
reset role;
rollback;

drop schema t cascade;
select 'ALL CONTACT SQL TESTS PASSED' as result;
