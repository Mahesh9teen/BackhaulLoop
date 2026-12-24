-- Account emails (welcome and "you signed in" notices). Additive.
--
-- The Amplify backend sends sign-in code emails only, so these two come from the app server (Amazon SES). The database decides whether one
-- may be sent: the welcome email goes out once per account, sign-in notices are throttled, and nothing goes to an address the sign-in
-- service has not verified (otherwise anyone could make us mail a stranger by signing up with their address and a password).

create table private.account_emails (
  id      bigint generated always as identity primary key,
  user_id text not null,
  kind    text not null check (kind in ('welcome', 'signin')),
  sent_at timestamptz not null default clock_timestamp()
);
create index account_emails_user_idx on private.account_emails (user_id, kind, sent_at desc);
alter table private.account_emails enable row level security;
revoke all on private.account_emails from public, anon, authenticated;

-- Who is calling, as the sign-in service vouches for it: id, address, whether the address is verified, and the saved display name.
create function public.my_account_identity() returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid();
begin
  return jsonb_build_object(
    'id', uid,
    'email', auth.email(),
    'email_verified', coalesce((auth.jwt()->>'email_verified')::boolean, false),
    'name', (select c.full_name from public.account_contacts c where c.user_id = uid));
end
$$;
revoke all on function public.my_account_identity() from public, anon;
grant execute on function public.my_account_identity() to authenticated;

-- Server role only. Records the right to send one email; returns false when it must not be sent.
-- welcome: once per account. signin: at most one per 10 minutes. Both: at most 20 emails per account per day.
create function public.claim_account_email(p_user text, p_kind text) returns boolean
  language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if p_user is null or btrim(p_user) = '' then raise exception 'user_required' using errcode = '22023'; end if;
  if p_kind not in ('welcome', 'signin') then raise exception 'invalid_kind' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('account_email:' || p_user, 0));
  if p_kind = 'welcome' and exists (select 1 from private.account_emails where user_id = p_user and kind = 'welcome') then return false; end if;
  if p_kind = 'signin' and exists (select 1 from private.account_emails where user_id = p_user and kind = 'signin' and sent_at > clock_timestamp() - interval '10 minutes') then return false; end if;
  if (select count(*) from private.account_emails where user_id = p_user and sent_at > clock_timestamp() - interval '1 day') >= 20 then return false; end if;
  insert into private.account_emails (user_id, kind) values (p_user, p_kind);
  return true;
end
$$;
revoke all on function public.claim_account_email(text, text) from public, anon, authenticated;
grant execute on function public.claim_account_email(text, text) to service_role;

-- Gives the claim back when sending failed, so a transient error does not use up the one welcome email.
create function public.release_account_email(p_user text, p_kind text) returns void
  language sql security definer set search_path = public, pg_temp
as $$
  delete from private.account_emails where id = (select id from private.account_emails where user_id = p_user and kind = p_kind order by id desc limit 1)
$$;
revoke all on function public.release_account_email(text, text) from public, anon, authenticated;
grant execute on function public.release_account_email(text, text) to service_role;

-- Account erasure also removes this log. The previous function becomes an internal step that only the wrapper (same owner) calls.
alter function public.erase_account_data(text) rename to erase_account_data_core;
revoke all on function public.erase_account_data_core(text) from public, anon, authenticated, service_role;

create function public.erase_account_data(p_user text) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare result jsonb;
begin
  result := public.erase_account_data_core(p_user);
  delete from private.account_emails where user_id = p_user;
  return result;
end
$$;
revoke all on function public.erase_account_data(text) from public, anon, authenticated;
grant execute on function public.erase_account_data(text) to service_role;
