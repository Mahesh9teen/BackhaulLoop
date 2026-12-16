-- Sender-issued tracking links for the recipient, and an owner/driver-only proof photo lookup.

-- Only a hash of the bearer token is stored. One active link per request; creating a new link replaces the old one.
create table private.tracking_shares (
  request_id uuid primary key references public.delivery_requests(id) on delete cascade,
  token_hash text not null unique,
  created_by text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  last_viewed_at timestamptz
);
alter table private.tracking_shares enable row level security;
revoke all on private.tracking_shares from public, anon, authenticated;

create function public.create_tracking_share(p_request_id uuid) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); r public.delivery_requests; token text; deadline timestamptz := clock_timestamp() + interval '72 hours';
begin
  perform private.lock_bookings();
  select * into r from public.delivery_requests where id = p_request_id and owner_id = uid for update;
  if not found or r.handshake_status <> 'accepted_by_both' or not r.sender_accepted or not r.driver_accepted then
    raise exception 'accepted_sender_required' using errcode = '42501';
  end if;
  token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into private.tracking_shares(request_id, token_hash, created_by, expires_at)
    values(r.id, encode(sha256(convert_to(token, 'UTF8')), 'hex'), uid, deadline)
    on conflict(request_id) do update set token_hash = excluded.token_hash, created_by = excluded.created_by,
      created_at = now(), expires_at = excluded.expires_at, last_viewed_at = null;
  return jsonb_build_object('token', token, 'expires_at', deadline);
end $$;

create function public.revoke_tracking_share(p_request_id uuid) returns boolean
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); removed int;
begin
  if not exists(select 1 from public.delivery_requests where id = p_request_id and owner_id = uid) then
    raise exception 'request_not_found' using errcode = '42501';
  end if;
  delete from private.tracking_shares where request_id = p_request_id;
  get diagnostics removed = row_count;
  return removed > 0;
end $$;

-- The token itself is unrecoverable; the sender only learns whether a link is active and when it expires.
create function public.tracking_share_status(p_request_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); s private.tracking_shares;
begin
  if not exists(select 1 from public.delivery_requests where id = p_request_id and owner_id = uid) then
    raise exception 'request_not_found' using errcode = '42501';
  end if;
  select * into s from private.tracking_shares where request_id = p_request_id and expires_at > clock_timestamp();
  return jsonb_build_object('active', s.request_id is not null, 'expires_at', s.expires_at, 'last_viewed_at', s.last_viewed_at);
end $$;

-- Public by design: whoever holds the token sees status, zones, estimates and the live van position near the drop-off only.
-- No business names, handling notes, payload, pickup coordinates or other deliveries. Every failure looks identical.
create function public.shared_tracking(p_token text) returns jsonb
  language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare s private.tracking_shares; r public.delivery_requests; live boolean; pos jsonb; phase text;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return jsonb_build_object('status', 'not_found'); end if;
  select * into s from private.tracking_shares
    where token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') and expires_at > clock_timestamp();
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  select * into r from public.delivery_requests where id = s.request_id;
  update private.tracking_shares set last_viewed_at = now() where request_id = s.request_id;
  live := r.handshake_status = 'accepted_by_both' and r.sender_accepted and r.driver_accepted;
  phase := case when r.handshake_status = 'cancelled' then 'cancelled'
    when r.handshake_status = 'delivered' then 'delivered'
    when not live then 'not_active'
    when r.handoff_dropoff_key is not null then 'awaiting_recipient_code'
    when r.handoff_pickup_key is not null then 'in_transit'
    else 'awaiting_pickup' end;
  pos := case when live and r.handoff_dropoff_key is null then private.visible_position(r.id, false) end;
  return jsonb_build_object('status', phase, 'zone_from', r.zone_from, 'zone_to', r.zone_to,
    'estimated_pickup_at', r.estimated_pickup_at, 'estimated_delivery_at', r.estimated_delivery_at, 'delivery_due_at', r.delivery_due_at,
    'recipient_code_required', r.require_recipient_code, 'expires_at', s.expires_at,
    'position', case when pos is null then null else pos || jsonb_build_object(
      'dropoff_latitude', st_y(r.dropoff::geometry), 'dropoff_longitude', st_x(r.dropoff::geometry)) end);
end $$;

revoke all on function public.create_tracking_share(uuid), public.revoke_tracking_share(uuid), public.tracking_share_status(uuid),
  public.shared_tracking(text) from public;
grant execute on function public.create_tracking_share(uuid), public.revoke_tracking_share(uuid), public.tracking_share_status(uuid) to authenticated;
grant execute on function public.shared_tracking(text) to anon, authenticated;

-- The recorded proof-photo key for one stage, returned only to the sender or the matched driver of an unlocked loop.
create function public.handoff_photo_key(p_request_id uuid, p_stage text) returns text
  language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); r public.delivery_requests;
begin
  if p_stage is null or p_stage not in ('pickup', 'delivery') then raise exception 'bad_stage' using errcode = '22023'; end if;
  select * into r from public.delivery_requests where id = p_request_id;
  if not found or r.handshake_status not in ('accepted_by_both', 'delivered') or (r.owner_id <> uid
    and not exists(select 1 from public.return_legs where id = r.matched_leg_id and owner_id = uid)) then
    raise exception 'unlocked_party_required' using errcode = '42501';
  end if;
  return case when p_stage = 'pickup' then r.handoff_pickup_key else r.handoff_dropoff_key end;
end $$;
revoke all on function public.handoff_photo_key(uuid, text) from public;
grant execute on function public.handoff_photo_key(uuid, text) to authenticated;
