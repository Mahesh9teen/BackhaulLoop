-- Public API keys and webhooks. Additive.
--
-- * api_keys: a key is generated in the browser, shown once, and only its SHA-256 hash is stored. The read-only HTTP API (/api/v1) hashes the
--   presented key, asks the database who it belongs to (server role only), and reads that owner's loops, ledger and profile through
--   server-only functions that take the owner explicitly. Keys never reach a table a client can query beyond name, prefix and dates.
-- * webhooks: a third notification channel. Delivery reuses the notification outbox, retries and per-channel log, so a webhook gets the same
--   events as email and push. The signing secret is generated in the database, returned once, and kept out of every client-readable column.

create table public.api_keys (
  id           uuid primary key default gen_random_uuid(),
  owner_id     text not null default auth.uid() references public.producer_profiles (user_id),
  name         text not null check (char_length(btrim(name)) between 1 and 60),
  prefix       text not null check (prefix ~ '^bhl_live_[A-Za-z0-9]{4}$'),
  key_hash     text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  expires_at   timestamptz,
  revoked_at   timestamptz
);
create index api_keys_owner_idx on public.api_keys (owner_id);
alter table public.api_keys enable row level security;
create policy "api_keys_select_own" on public.api_keys for select to authenticated using (owner_id = (select auth.uid()));
grant select (id, name, prefix, created_at, last_used_at, expires_at, revoked_at) on public.api_keys to authenticated;

create function public.register_api_key(p_name text, p_prefix text, p_hash text, p_days int default null) returns uuid
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); new_id uuid;
begin
  if p_days is not null and p_days not between 1 and 730 then raise exception 'invalid_expiry' using errcode = '22023'; end if;
  if (select count(*) from public.api_keys where owner_id = uid and revoked_at is null and (expires_at is null or expires_at > now())) >= 5 then
    raise exception 'too_many_keys' using errcode = '54000';
  end if;
  insert into public.api_keys (owner_id, name, prefix, key_hash, expires_at)
    values (uid, btrim(p_name), p_prefix, p_hash, case when p_days is not null then now() + make_interval(days => p_days) end) returning id into new_id;
  return new_id;
end
$$;
revoke all on function public.register_api_key(text, text, text, int) from public, anon;
grant execute on function public.register_api_key(text, text, text, int) to authenticated;

create function public.revoke_api_key(p_id uuid) returns boolean
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid();
begin
  update public.api_keys set revoked_at = coalesce(revoked_at, now()) where id = p_id and owner_id = uid;
  return found;
end
$$;
revoke all on function public.revoke_api_key(uuid) from public, anon;
grant execute on function public.revoke_api_key(uuid) to authenticated;

-- ---- Server-only: used by /api/v1 with the app's own role --------------------------------------------------------------------------------------
create function public.api_authenticate(p_hash text) returns text
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare k public.api_keys;
begin
  select * into k from public.api_keys where key_hash = p_hash and revoked_at is null and (expires_at is null or expires_at > now());
  if not found then return null; end if;
  if k.last_used_at is null or k.last_used_at < now() - interval '1 minute' then update public.api_keys set last_used_at = now() where id = k.id; end if;
  return k.owner_id;
end
$$;

-- Keyset paging on (created_at, id), newest first. The cursor keeps the full microsecond timestamp, so rows that share a timestamp (common: many
-- occurrences are made in one transaction) are neither skipped nor repeated across pages.
create function public.api_list_loops(p_owner text, p_status text default null, p_limit int default 50, p_before_ts timestamptz default null, p_before_id uuid default null) returns jsonb
  language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.created_at desc, x.id desc), '[]') from (
    select r.id, case when r.owner_id = p_owner then 'sender' else 'driver' end as role, r.handshake_status as status, r.zone_from, r.zone_to, r.payload_kg,
           r.loop_price_usd, r.created_at, r.accepted_at, r.picked_up_at, r.delivered_at, r.cancelled_at, r.cancellation_reason
    from public.delivery_requests r left join public.return_legs l on l.id = coalesce(r.matched_leg_id, r.cancelled_leg_id)
    where (r.owner_id = p_owner or l.owner_id = p_owner)
      and (p_status is null or r.handshake_status = p_status)
      and (p_before_ts is null or (r.created_at, r.id) < (p_before_ts, coalesce(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
    order by r.created_at desc, r.id desc limit least(greatest(coalesce(p_limit, 50), 1), 100)
  ) x
$$;

create function public.api_get_loop(p_owner text, p_id uuid) returns jsonb
  language sql stable security definer set search_path = public, pg_temp
as $$
  select row_to_json(x)::jsonb from (
    select r.id, case when r.owner_id = p_owner then 'sender' else 'driver' end as role, r.handshake_status as status, r.zone_from, r.zone_to, r.payload_kg,
           r.loop_price_usd, r.created_at, r.accepted_at, r.picked_up_at, r.delivered_at, r.cancelled_at, r.cancellation_reason
    from public.delivery_requests r left join public.return_legs l on l.id = coalesce(r.matched_leg_id, r.cancelled_leg_id)
    where r.id = p_id and (r.owner_id = p_owner or l.owner_id = p_owner)
  ) x
$$;

create function public.api_ledger(p_owner text) returns jsonb
  language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.month desc), '[]') from (
    select date_trunc('month', created_at)::date as month,
           coalesce(sum(amount_usd) filter (where role = 'sender'), 0) as saved_usd,
           coalesce(sum(amount_usd) filter (where role = 'driver'), 0) as earned_usd,
           coalesce(sum(empty_km_cut), 0) as empty_km_cut, coalesce(sum(co2_kg), 0) as co2_kg, count(distinct request_id) as loops
    from public.savings_ledger where business_id = p_owner group by 1
  ) x
$$;

create function public.api_me(p_owner text) returns jsonb
  language sql stable security definer set search_path = public, pg_temp
as $$
  select row_to_json(x)::jsonb from (select business_name, vehicle_type, created_at from public.producer_profiles where user_id = p_owner) x
$$;
revoke all on function public.api_authenticate(text), public.api_list_loops(text, text, int, timestamptz, uuid), public.api_get_loop(text, uuid),
  public.api_ledger(text), public.api_me(text) from public, anon, authenticated;
grant execute on function public.api_authenticate(text), public.api_list_loops(text, text, int, timestamptz, uuid), public.api_get_loop(text, uuid),
  public.api_ledger(text), public.api_me(text) to service_role;

-- ---- Webhooks as a notification channel ------------------------------------------------------------------------------------------------------------
alter table public.notification_channels drop constraint notification_channels_channel_check;
alter table public.notification_channels add constraint notification_channels_channel_check check (channel in ('email', 'web_push', 'webhook'));
alter table public.notification_channels drop constraint if exists notification_channels_check;
do $$ declare c text; begin
  for c in select conname from pg_constraint where conrelid = 'public.notification_channels'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%p256dh%' loop
    execute format('alter table public.notification_channels drop constraint %I', c);
  end loop;
end $$;
alter table public.notification_channels add constraint notification_channels_shape_check check (
  (channel = 'web_push' and p256dh is not null and auth_secret is not null)
  or (channel = 'email' and p256dh is null and auth_secret is null)
  or (channel = 'webhook' and p256dh is null and auth_secret is not null));

-- A webhook URL must be https, on a public-looking host name, with no credentials, no custom port and no IP literal. The delivering Lambda
-- checks again what the name resolves to at send time, so a name that later points inside a network is still refused.
create function private.valid_webhook_url(p_url text) returns boolean
  language plpgsql immutable set search_path = pg_temp
as $$
declare host text;
begin
  if p_url is null or char_length(p_url) > 500 or p_url !~ '^https://[^\s]+$' then return false; end if;
  host := lower(substring(p_url from '^https://([^/?#]+)'));
  if host is null or host ~ '[@:\[\]]' then return false; end if;
  if host !~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' then return false; end if;
  if host ~ '^[0-9.]+$' then return false; end if;
  if host ~ '\.(local|localhost|internal|intranet|lan|home|corp|test|invalid|example)$' or host in ('localhost') then return false; end if;
  return true;
end
$$;

create function public.register_webhook(p_url text) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); new_id uuid; secret text;
begin
  if not private.valid_webhook_url(btrim(p_url)) then raise exception 'invalid_webhook_url' using errcode = '22023'; end if;
  if (select count(*) from public.notification_channels where user_id = uid and channel = 'webhook') >= 3 then raise exception 'webhook_limit_reached' using errcode = '22023'; end if;
  if exists (select 1 from public.notification_channels where user_id = uid and channel = 'webhook' and address = btrim(p_url)) then raise exception 'webhook_exists' using errcode = '23505'; end if;
  perform private.channel_slot(uid);
  secret := 'whsec_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.notification_channels (user_id, channel, address, auth_secret, verified_at) values (uid, 'webhook', btrim(p_url), secret, now()) returning id into new_id;
  return jsonb_build_object('id', new_id, 'secret', secret);
end
$$;
revoke all on function public.register_webhook(text) from public, anon;
grant execute on function public.register_webhook(text) to authenticated;

create function public.rotate_webhook_secret(p_id uuid) returns text
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); secret text := 'whsec_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  update public.notification_channels set auth_secret = secret where id = p_id and user_id = uid and channel = 'webhook';
  if not found then raise exception 'webhook_not_found' using errcode = '42501'; end if;
  return secret;
end
$$;
revoke all on function public.rotate_webhook_secret(uuid) from public, anon;
grant execute on function public.rotate_webhook_secret(uuid) to authenticated;

-- Erasure removes keys; webhook channels already go with notification_channels.
create or replace function public.erase_account_data(p_user text) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare result jsonb;
begin
  delete from public.api_keys where owner_id = p_user;
  delete from public.recurring_schedules where owner_id = p_user;
  update public.delivery_requests set delivery_template_id = null where owner_id = p_user and delivery_template_id is not null;
  result := public.erase_account_data_core(p_user);
  delete from private.account_emails where user_id = p_user;
  delete from public.loop_ratings where rater_id = p_user or ratee_id = p_user;
  delete from public.loop_messages where sender_id = p_user;
  delete from public.loop_chat_reads where user_id = p_user;
  return result;
end
$$;
revoke all on function public.erase_account_data(text) from public, anon, authenticated;
grant execute on function public.erase_account_data(text) to service_role;
