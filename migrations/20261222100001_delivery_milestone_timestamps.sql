-- Delivery milestone timestamps. Additive: two nullable columns stamped by a trigger, so both parties can see how long each stage took.
-- Clients have no insert/update grant on these columns (grants on delivery_requests are per column), so only this trigger writes them.
-- Existing rows keep null until their next transition; the app shows a stage as "not recorded" rather than guessing.

alter table public.delivery_requests
  add column accepted_at timestamptz,
  add column picked_up_at timestamptz;

create function private.stamp_delivery_milestones() returns trigger
  language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if old.handshake_status is distinct from 'accepted_by_both' and new.handshake_status = 'accepted_by_both' then
    new.accepted_at := coalesce(new.accepted_at, now());
  end if;
  if old.handoff_pickup_key is null and new.handoff_pickup_key is not null then
    new.picked_up_at := coalesce(new.picked_up_at, now());
  end if;
  return new;
end $$;
revoke all on function private.stamp_delivery_milestones() from public;

create trigger delivery_requests_stamp_milestones
  before update of handshake_status, handoff_pickup_key on public.delivery_requests
  for each row execute function private.stamp_delivery_milestones();

-- Notifications now carry how long each stage took, so the inbox, email and push can say "Transit took 42 min".
-- Only whole non-negative seconds are added, and only when both stamps exist (older rows simply omit them).
create or replace function private.notify_request_events() returns trigger
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  system_actor boolean := coalesce(current_setting('bhl.system_actor', true), 'off') = 'on';
  actor text := case when coalesce(current_setting('bhl.system_actor', true), 'off') = 'on' then null else auth.uid() end;
  leg uuid := coalesce(new.matched_leg_id, new.cancelled_leg_id, old.matched_leg_id);
  driver text;
  base jsonb := jsonb_build_object('zone_from', new.zone_from, 'zone_to', new.zone_to, 'payload_kg', new.payload_kg);
  other text;
  waited jsonb := '{}'::jsonb;
  timings jsonb := '{}'::jsonb;
begin
  select owner_id into driver from public.return_legs where id = leg;

  if new.accepted_at is not null and new.picked_up_at is not null and new.picked_up_at >= new.accepted_at then
    waited := jsonb_build_object('waited_seconds', floor(extract(epoch from (new.picked_up_at - new.accepted_at)))::int);
  end if;
  if new.picked_up_at is not null and new.delivered_at is not null and new.delivered_at >= new.picked_up_at then
    timings := jsonb_build_object('transit_seconds', floor(extract(epoch from (new.delivered_at - new.picked_up_at)))::int);
  end if;
  if new.accepted_at is not null and new.delivered_at is not null and new.delivered_at >= new.accepted_at then
    timings := timings || jsonb_build_object('total_seconds', floor(extract(epoch from (new.delivered_at - new.accepted_at)))::int);
  end if;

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
    if new.owner_id is distinct from actor then perform private.notify(new.owner_id, 'pickup_recorded', new.id, leg, base || waited); end if;
  end if;

  if old.handshake_status <> 'delivered' and new.handshake_status = 'delivered' then
    if driver is distinct from actor then perform private.notify(driver, 'delivered', new.id, leg, base || timings); end if;
    if new.owner_id is distinct from actor then perform private.notify(new.owner_id, 'delivered', new.id, leg, base || timings); end if;
  end if;

  if old.handshake_status <> 'cancelled' and new.handshake_status = 'cancelled' then
    other := case when new.cancelled_by = new.owner_id then driver else new.owner_id end;
    perform private.notify(other, 'cancelled', new.id, leg, base || jsonb_build_object('reason', new.cancellation_reason));
  end if;
  return new;
end $$;
revoke all on function private.notify_request_events() from public;
