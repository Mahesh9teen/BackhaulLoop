-- Event-driven instant matching and a transactional notification outbox.

alter table public.delivery_requests add column instant_match boolean not null default false;
grant insert (instant_match) on public.delivery_requests to authenticated;
-- Trips opt in separately: a driver who needs to configure separate bays must be able to do so before any load is attached.
alter table public.return_legs add column instant_match boolean not null default false;
grant insert (instant_match) on public.return_legs to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Notification outbox. Rows are written only by triggers in the same transaction as the event.
-- The in-app inbox reads them; an optional external dispatcher claims undispatched rows as service_role.
-- Payloads carry public zone labels and weights only, never exact addresses or notes.
-- ---------------------------------------------------------------------------------------------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id text not null,
  kind text not null check (kind in ('loop_proposed', 'loop_accepted', 'loop_confirmed', 'pickup_recorded', 'delivered', 'cancelled')),
  request_id uuid references public.delivery_requests(id) on delete cascade,
  leg_id uuid,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  dispatched_at timestamptz,
  dispatch_attempts int not null default 0
);
create index notifications_recipient_idx on public.notifications(recipient_id, created_at desc);
create index notifications_undispatched_idx on public.notifications(created_at) where dispatched_at is null;
alter table public.notifications enable row level security;
create policy "notifications_read_own" on public.notifications for select to authenticated using (recipient_id = (select auth.uid()));
grant select on public.notifications to authenticated;

create function private.notify(p_recipient text, p_kind text, p_request uuid, p_leg uuid, p_payload jsonb) returns void
  language sql security definer set search_path = public, pg_temp
as $$
  insert into public.notifications(recipient_id, kind, request_id, leg_id, payload)
  select p_recipient, p_kind, p_request, p_leg, p_payload where p_recipient is not null
$$;
revoke all on function private.notify(text, text, uuid, uuid, jsonb) from public;

-- Instant matching proposes on behalf of nobody, so both parties are told; otherwise the acting user is not notified of their own action.
create function private.notify_request_events() returns trigger
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  system_actor boolean := coalesce(current_setting('bhl.system_actor', true), 'off') = 'on';
  actor text := case when coalesce(current_setting('bhl.system_actor', true), 'off') = 'on' then null else auth.uid() end;
  leg uuid := coalesce(new.matched_leg_id, new.cancelled_leg_id, old.matched_leg_id);
  driver text;
  base jsonb := jsonb_build_object('zone_from', new.zone_from, 'zone_to', new.zone_to, 'payload_kg', new.payload_kg);
  other text;
begin
  select owner_id into driver from public.return_legs where id = leg;

  if old.matched_leg_id is null and new.matched_leg_id is not null and new.handshake_status = 'proposed' then
    if driver is distinct from actor then
      perform private.notify(driver, 'loop_proposed', new.id, leg, base || jsonb_build_object('role', 'driver', 'instant', system_actor)); end if;
    if new.owner_id is distinct from actor then
      perform private.notify(new.owner_id, 'loop_proposed', new.id, leg, base || jsonb_build_object('role', 'sender', 'instant', system_actor)); end if;
  end if;

  if new.handshake_status = 'proposed' and not (new.sender_accepted and new.driver_accepted) then
    if not old.sender_accepted and new.sender_accepted and driver is distinct from actor then
      perform private.notify(driver, 'loop_accepted', new.id, leg, base || jsonb_build_object('by', 'sender')); end if;
    if not old.driver_accepted and new.driver_accepted and new.owner_id is distinct from actor then
      perform private.notify(new.owner_id, 'loop_accepted', new.id, leg, base || jsonb_build_object('by', 'driver')); end if;
  end if;

  if old.handshake_status <> 'accepted_by_both' and new.handshake_status = 'accepted_by_both' then
    if driver is distinct from actor then perform private.notify(driver, 'loop_confirmed', new.id, leg, base); end if;
    if new.owner_id is distinct from actor then perform private.notify(new.owner_id, 'loop_confirmed', new.id, leg, base); end if;
  end if;

  if old.handoff_pickup_key is null and new.handoff_pickup_key is not null then
    if new.owner_id is distinct from actor then perform private.notify(new.owner_id, 'pickup_recorded', new.id, leg, base); end if;
  end if;

  if old.handshake_status <> 'delivered' and new.handshake_status = 'delivered' then
    if driver is distinct from actor then perform private.notify(driver, 'delivered', new.id, leg, base); end if;
    if new.owner_id is distinct from actor then perform private.notify(new.owner_id, 'delivered', new.id, leg, base); end if;
  end if;

  if old.handshake_status <> 'cancelled' and new.handshake_status = 'cancelled' then
    other := case when new.cancelled_by = new.owner_id then driver else new.owner_id end;
    perform private.notify(other, 'cancelled', new.id, leg, base || jsonb_build_object('reason', new.cancellation_reason));
  end if;
  return new;
end $$;
revoke all on function private.notify_request_events() from public;
create trigger delivery_requests_notify after update on public.delivery_requests
  for each row execute function private.notify_request_events();

create function public.mark_notifications_read(p_ids uuid[] default null) returns int
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); changed int;
begin
  update public.notifications set read_at = now()
    where recipient_id = uid and read_at is null and (p_ids is null or id = any(p_ids));
  get diagnostics changed = row_count;
  return changed;
end $$;
revoke all on function public.mark_notifications_read(uuid[]) from public;
grant execute on function public.mark_notifications_read(uuid[]) to authenticated;

-- Dispatcher seam: claim undispatched rows (skip locked so concurrent workers never double-send), then acknowledge.
create function public.claim_notifications(p_limit int default 50) returns setof public.notifications
  language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  return query
    with picked as (
      select n.id from public.notifications n where n.dispatched_at is null and n.dispatch_attempts < 5
      order by n.created_at limit least(greatest(coalesce(p_limit, 50), 1), 200) for update skip locked
    )
    update public.notifications n set dispatch_attempts = n.dispatch_attempts + 1 from picked where n.id = picked.id returning n.*;
end $$;
create function public.ack_notifications(p_ids uuid[]) returns int
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare changed int;
begin
  update public.notifications set dispatched_at = now() where id = any(p_ids) and dispatched_at is null;
  get diagnostics changed = row_count;
  return changed;
end $$;
revoke all on function public.claim_notifications(int), public.ack_notifications(uuid[]) from public;
grant execute on function public.claim_notifications(int), public.ack_notifications(uuid[]) to service_role;

-- ---------------------------------------------------------------------------------------------
-- Instant matching. Proposals only: both businesses must still accept before any address unlocks.
-- Failures never block the insert that triggered them.
-- ---------------------------------------------------------------------------------------------
create function private.instant_match_request(p_request_id uuid) returns boolean
  language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare r public.delivery_requests; c record;
begin
  perform private.lock_bookings();
  select * into r from public.delivery_requests where id = p_request_id;
  if not found or not r.instant_match or r.handshake_status <> 'pending' or r.matched_leg_id is not null then return false; end if;
  select cl.leg_id into c from private.candidate_legs(r.id) cl
    join public.return_legs l on l.id = cl.leg_id and l.depart_at > clock_timestamp()
    order by cl.score, cl.leg_id limit 1;
  if not found then return false; end if;
  perform set_config('bhl.system_actor', 'on', true);
  begin
    perform private.reserve_loop(r.id, c.leg_id, r.owner_id);
  exception when others then
    perform set_config('bhl.system_actor', 'off', true);
    return false;
  end;
  perform set_config('bhl.system_actor', 'off', true);
  return true;
end $$;
revoke all on function private.instant_match_request(uuid) from public;

create function private.instant_match_leg(p_leg_id uuid) returns int
  language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare r record; matched int := 0;
begin
  perform private.lock_bookings();
  perform set_config('bhl.system_actor', 'on', true);
  for r in
    select d.id, d.owner_id from public.delivery_requests d
    join public.return_legs l on l.id = p_leg_id and l.status = 'open' and l.depart_at > clock_timestamp()
    where d.instant_match and d.handshake_status = 'pending' and d.matched_leg_id is null and d.owner_id <> l.owner_id
      and d.cooperative_id is not distinct from l.cooperative_id
      and st_dwithin(l.route, d.pickup, l.max_detour_meters) and st_dwithin(l.route, d.dropoff, l.max_detour_meters)
    order by d.created_at, d.id limit 20
  loop
    if exists(select 1 from private.candidate_legs(r.id) where leg_id = p_leg_id) then
      begin
        perform private.reserve_loop(r.id, p_leg_id, r.owner_id);
        matched := matched + 1;
      exception when others then null;
      end;
    end if;
  end loop;
  perform set_config('bhl.system_actor', 'off', true);
  return matched;
end $$;
revoke all on function private.instant_match_leg(uuid) from public;

create function private.trg_instant_match_request() returns trigger
  language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if coalesce(current_setting('bhl.preview', true), 'off') <> 'on' then perform private.instant_match_request(new.id); end if;
  return null;
end $$;
create function private.trg_instant_match_leg() returns trigger
  language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if coalesce(current_setting('bhl.preview', true), 'off') <> 'on' then perform private.instant_match_leg(new.id); end if;
  return null;
end $$;
revoke all on function private.trg_instant_match_request(), private.trg_instant_match_leg() from public;
create trigger delivery_requests_instant_match after insert on public.delivery_requests
  for each row when (new.instant_match) execute function private.trg_instant_match_request();
create trigger return_legs_instant_match after insert on public.return_legs
  for each row when (new.status = 'open' and new.instant_match) execute function private.trg_instant_match_leg();

-- ---------------------------------------------------------------------------------------------
-- Nightly housekeeping for the ephemeral data added above, through the existing service-role RPC.
-- ---------------------------------------------------------------------------------------------
create function private.purge_expired_ephemeral() returns void
  language sql security definer set search_path = public, pg_temp
as $$
  delete from private.trip_tracking_sessions where expires_at <= clock_timestamp();
  delete from private.tracking_shares where expires_at <= now() - interval '7 days';
  delete from private.preview_log where at < now() - interval '1 day';
  delete from public.notifications where created_at < now() - interval '90 days' or (read_at is not null and read_at < now() - interval '30 days');
$$;
revoke all on function private.purge_expired_ephemeral() from public;

alter function public.refresh_ledger_rollups() rename to refresh_ledger_rollups_before_ephemeral_purge;
alter function public.refresh_ledger_rollups_before_ephemeral_purge() set schema private;
revoke all on function private.refresh_ledger_rollups_before_ephemeral_purge() from public, authenticated, service_role;
create function public.refresh_ledger_rollups() returns jsonb
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare result jsonb;
begin
  result := private.refresh_ledger_rollups_before_ephemeral_purge();
  perform private.purge_expired_ephemeral();
  return result;
end $$;
revoke all on function public.refresh_ledger_rollups() from public;
grant execute on function public.refresh_ledger_rollups() to service_role;
