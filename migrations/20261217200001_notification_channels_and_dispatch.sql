-- Notification dispatch: verified delivery channels (email, Web Push), per-channel delivery tracking and the service-role RPCs
-- used by the notification-dispatcher Lambda. The in-app inbox (public.notifications) is unchanged.
--
-- Privacy: a channel only ever receives the same zone-label/weight payloads the inbox shows, never addresses or notes.
-- Email channels must be verified from the inbox they point at; Web Push subscriptions are created by the user's own browser.

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('loop_proposed', 'loop_accepted', 'loop_confirmed', 'pickup_recorded', 'delivered', 'cancelled', 'test'));

create table public.notification_channels (
  id uuid primary key default gen_random_uuid(),
  user_id text not null references public.producer_profiles(user_id) on delete cascade,
  channel text not null check (channel in ('email', 'web_push')),
  address text not null check (char_length(address) between 3 and 2048),
  p256dh text,
  auth_secret text,
  verified_at timestamptz,
  enabled boolean not null default true,
  disabled_reason text,
  created_at timestamptz not null default now(),
  last_delivered_at timestamptz,
  unique (user_id, channel, address),
  check ((channel = 'web_push' and p256dh is not null and auth_secret is not null) or (channel = 'email' and p256dh is null and auth_secret is null))
);
create index notification_channels_user_idx on public.notification_channels(user_id);
alter table public.notification_channels enable row level security;
create policy "channels_read_own" on public.notification_channels for select to authenticated using (user_id = (select auth.uid()));
-- The subscription keys are secrets of the push service relationship: owners can see the channel, not its keys.
grant select (id, user_id, channel, address, verified_at, enabled, disabled_reason, created_at, last_delivered_at) on public.notification_channels to authenticated;

create table private.channel_verifications (
  channel_id uuid primary key references public.notification_channels(id) on delete cascade,
  token_hash text,
  requested_at timestamptz not null default now(),
  sent_at timestamptz,
  expires_at timestamptz,
  attempts int not null default 0
);
alter table private.channel_verifications enable row level security;
revoke all on private.channel_verifications from public, anon, authenticated;

create table private.notification_deliveries (
  notification_id uuid not null references public.notifications(id) on delete cascade,
  channel_id uuid not null references public.notification_channels(id) on delete cascade,
  status text not null check (status in ('sent', 'retry', 'gone')),
  attempts int not null default 1,
  last_error text,
  delivered_at timestamptz,
  primary key (notification_id, channel_id)
);
alter table private.notification_deliveries enable row level security;
revoke all on private.notification_deliveries from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- User-facing registration. Every function checks auth.uid(); there are no direct table writes.
-- ---------------------------------------------------------------------------------------------
create function private.channel_slot(p_uid text) returns void
  language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if (select count(*) from public.notification_channels where user_id = p_uid and enabled) >= 5 then
    raise exception 'channel_limit_reached' using errcode = '22023';
  end if;
end $$;
revoke all on function private.channel_slot(text) from public;

create function public.register_email_channel(p_email text) returns uuid
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); email text := lower(btrim(p_email)); ch public.notification_channels; v private.channel_verifications;
begin
  if email is null or char_length(email) > 254 or email !~ '^[^@\s,;<>"]{1,64}@[^@\s,;<>"]{1,190}\.[^@\s,;<>"]{2,}$' then
    raise exception 'invalid_email' using errcode = '22023';
  end if;
  select * into ch from public.notification_channels where user_id = uid and channel = 'email' and address = email;
  if found then
    if ch.verified_at is not null then
      update public.notification_channels set enabled = true, disabled_reason = null where id = ch.id;
      return ch.id;
    end if;
    select * into v from private.channel_verifications where channel_id = ch.id;
    if found and v.requested_at > now() - interval '10 minutes' then raise exception 'verification_recently_requested' using errcode = '22023'; end if;
  else
    perform private.channel_slot(uid);
    insert into public.notification_channels(user_id, channel, address) values (uid, 'email', email) returning * into ch;
  end if;
  insert into private.channel_verifications(channel_id) values (ch.id)
    on conflict (channel_id) do update set token_hash = null, requested_at = now(), sent_at = null, expires_at = null, attempts = 0;
  update public.notification_channels set enabled = true, disabled_reason = null where id = ch.id;
  return ch.id;
end $$;

create function public.confirm_notification_channel(p_token text) returns boolean
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); v private.channel_verifications;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return false; end if;
  select cv.* into v from private.channel_verifications cv join public.notification_channels c on c.id = cv.channel_id
    where cv.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') and cv.expires_at > now() and c.user_id = uid for update of cv;
  if not found then return false; end if;
  update public.notification_channels set verified_at = now(), enabled = true, disabled_reason = null where id = v.channel_id;
  delete from private.channel_verifications where channel_id = v.channel_id;
  return true;
end $$;

create function public.register_push_channel(p_endpoint text, p_p256dh text, p_auth text) returns uuid
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); ch public.notification_channels; new_id uuid;
begin
  if p_endpoint is null or char_length(p_endpoint) > 2000 or p_endpoint !~ '^https://[^\s]+$' then raise exception 'invalid_push_endpoint' using errcode = '22023'; end if;
  if p_p256dh is null or p_auth is null or p_p256dh !~ '^[A-Za-z0-9_-]{20,200}$' or p_auth !~ '^[A-Za-z0-9_-]{8,100}$' then
    raise exception 'invalid_push_keys' using errcode = '22023';
  end if;
  select * into ch from public.notification_channels where user_id = uid and channel = 'web_push' and address = p_endpoint;
  if found then
    update public.notification_channels set p256dh = p_p256dh, auth_secret = p_auth, enabled = true, disabled_reason = null where id = ch.id;
    return ch.id;
  end if;
  perform private.channel_slot(uid);
  insert into public.notification_channels(user_id, channel, address, p256dh, auth_secret, verified_at)
    values (uid, 'web_push', p_endpoint, p_p256dh, p_auth, now()) returning id into new_id;
  return new_id;
end $$;

create function public.set_notification_channel_enabled(p_id uuid, p_enabled boolean) returns boolean
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); ch public.notification_channels;
begin
  select * into ch from public.notification_channels where id = p_id and user_id = uid;
  if not found then raise exception 'channel_not_found' using errcode = '42501'; end if;
  if p_enabled and ch.enabled is not true then perform private.channel_slot(uid); end if;
  update public.notification_channels set enabled = coalesce(p_enabled, false), disabled_reason = case when p_enabled then null else 'disabled_by_user' end where id = p_id;
  return true;
end $$;

create function public.remove_notification_channel(p_id uuid) returns boolean
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare removed int;
begin
  delete from public.notification_channels where id = p_id and user_id = private.require_uid();
  get diagnostics removed = row_count;
  return removed > 0;
end $$;

-- A visible way to check the whole pipeline end to end: one test message per minute to yourself.
create function public.request_test_notification() returns uuid
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); result uuid;
begin
  if exists(select 1 from public.notifications where recipient_id = uid and kind = 'test' and created_at > now() - interval '1 minute') then
    raise exception 'test_recently_sent' using errcode = '22023';
  end if;
  insert into public.notifications(recipient_id, kind, payload) values (uid, 'test', '{}'::jsonb) returning id into result;
  return result;
end $$;

revoke all on function public.register_email_channel(text), public.confirm_notification_channel(text), public.register_push_channel(text, text, text),
  public.set_notification_channel_enabled(uuid, boolean), public.remove_notification_channel(uuid), public.request_test_notification() from public;
grant execute on function public.register_email_channel(text), public.confirm_notification_channel(text), public.register_push_channel(text, text, text),
  public.set_notification_channel_enabled(uuid, boolean), public.remove_notification_channel(uuid), public.request_test_notification() to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Dispatcher (service role only). Skip-locked claims make overlapping runs safe; per-channel delivery rows make retries
-- idempotent, so a notification already sent by email is never emailed twice because push failed.
-- ---------------------------------------------------------------------------------------------
create function public.claim_channel_verifications(p_limit int default 20)
  returns table(channel_id uuid, address text, token text)
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare r record; tok text;
begin
  for r in
    select v.channel_id as cid, c.address as addr from private.channel_verifications v join public.notification_channels c on c.id = v.channel_id
    where v.sent_at is null and c.verified_at is null and c.enabled and v.attempts < 3
    order by v.requested_at limit least(greatest(coalesce(p_limit, 20), 1), 100) for update of v skip locked
  loop
    tok := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
    update private.channel_verifications cv set token_hash = encode(sha256(convert_to(tok, 'UTF8')), 'hex'), sent_at = now(),
      expires_at = now() + interval '24 hours', attempts = cv.attempts + 1 where cv.channel_id = r.cid;
    channel_id := r.cid; address := r.addr; token := tok;
    return next;
  end loop;
end $$;

-- The verification email could not be sent: make the channel claimable again, or give up after three attempts.
create function public.release_channel_verification(p_channel_id uuid) returns void
  language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  update private.channel_verifications set sent_at = null, token_hash = null, expires_at = null where channel_id = p_channel_id;
  update public.notification_channels c set enabled = false, disabled_reason = 'verification_failed'
    where c.id = p_channel_id and exists(select 1 from private.channel_verifications v where v.channel_id = c.id and v.attempts >= 3);
end $$;

create function public.claim_notification_batch(p_limit int default 50) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare n public.notifications; result jsonb := '[]'::jsonb; targets jsonb;
begin
  for n in
    select x.* from public.notifications x where x.dispatched_at is null and x.dispatch_attempts < 5
    order by x.created_at limit least(greatest(coalesce(p_limit, 50), 1), 200) for update skip locked
  loop
    select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'channel', c.channel, 'address', c.address, 'p256dh', c.p256dh, 'auth_secret', c.auth_secret)), '[]'::jsonb)
      into targets
      from public.notification_channels c
      where c.user_id = n.recipient_id and c.verified_at is not null and c.enabled
        and not exists(select 1 from private.notification_deliveries d where d.notification_id = n.id and d.channel_id = c.id and d.status = 'sent');
    if jsonb_array_length(targets) = 0 then
      -- Nothing to send (no channels, or all already sent): the inbox row is the whole delivery.
      update public.notifications set dispatched_at = now() where id = n.id;
    else
      update public.notifications set dispatch_attempts = dispatch_attempts + 1 where id = n.id;
      result := result || jsonb_build_array(jsonb_build_object('id', n.id, 'recipient_id', n.recipient_id, 'kind', n.kind, 'request_id', n.request_id,
        'payload', n.payload, 'created_at', n.created_at, 'channels', targets));
    end if;
  end loop;
  return result;
end $$;

create function public.record_notification_delivery(p_notification_id uuid, p_channel_id uuid, p_outcome text, p_error text default null) returns void
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare n public.notifications;
begin
  if p_outcome is null or p_outcome not in ('sent', 'retry', 'gone') then raise exception 'bad_outcome' using errcode = '22023'; end if;
  select * into n from public.notifications where id = p_notification_id for update;
  if not found or not exists(select 1 from public.notification_channels where id = p_channel_id and user_id = n.recipient_id) then
    raise exception 'unknown_delivery' using errcode = '22023';
  end if;
  insert into private.notification_deliveries(notification_id, channel_id, status, last_error, delivered_at)
    values (p_notification_id, p_channel_id, p_outcome, left(p_error, 300), case when p_outcome = 'sent' then now() end)
    on conflict (notification_id, channel_id) do update set status = excluded.status, attempts = private.notification_deliveries.attempts + 1,
      last_error = excluded.last_error, delivered_at = coalesce(excluded.delivered_at, private.notification_deliveries.delivered_at)
    where private.notification_deliveries.status <> 'sent';
  if p_outcome = 'sent' then update public.notification_channels set last_delivered_at = now() where id = p_channel_id; end if;
  if p_outcome = 'gone' then update public.notification_channels set enabled = false, disabled_reason = 'endpoint_gone' where id = p_channel_id; end if;
  if not exists(select 1 from public.notification_channels c where c.user_id = n.recipient_id and c.verified_at is not null and c.enabled
      and not exists(select 1 from private.notification_deliveries d where d.notification_id = n.id and d.channel_id = c.id and d.status = 'sent')) then
    update public.notifications set dispatched_at = now() where id = n.id and dispatched_at is null;
  end if;
end $$;

revoke all on function public.claim_channel_verifications(int), public.release_channel_verification(uuid), public.claim_notification_batch(int),
  public.record_notification_delivery(uuid, uuid, text, text) from public;
grant execute on function public.claim_channel_verifications(int), public.release_channel_verification(uuid), public.claim_notification_batch(int),
  public.record_notification_delivery(uuid, uuid, text, text) to service_role;

-- Nightly housekeeping also drops stale verification requests.
create or replace function private.purge_expired_ephemeral() returns void
  language sql security definer set search_path = public, pg_temp
as $$
  delete from private.trip_tracking_sessions where expires_at <= clock_timestamp();
  delete from private.tracking_shares where expires_at <= now() - interval '7 days';
  delete from private.preview_log where at < now() - interval '1 day';
  delete from private.channel_verifications where expires_at < now() - interval '1 day' or (sent_at is null and requested_at < now() - interval '7 days');
  delete from public.notifications where created_at < now() - interval '90 days' or (read_at is not null and read_at < now() - interval '30 days');
$$;
