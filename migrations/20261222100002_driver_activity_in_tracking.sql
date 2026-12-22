-- Tell both parties whether the driver is actively sharing a location, even when this sender may not yet see it.
-- Additive: one new key in tracking_for_request. Who may see a position is unchanged (a sender still sees the trip-level van only while
-- their own stop is next), so this reveals nothing about other senders; it only says "the driver is active".
create or replace function public.tracking_for_request(p_request_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, extensions, pg_temp
as $$
declare uid text := private.require_uid(); r public.delivery_requests; as_driver boolean; live boolean; pos jsonb; sharing boolean;
begin
  select * into r from public.delivery_requests where id = p_request_id;
  if not found then raise exception 'unlocked_party_required' using errcode = '42501'; end if;
  as_driver := exists(select 1 from public.return_legs where id = r.matched_leg_id and owner_id = uid);
  if r.owner_id <> uid and not as_driver then raise exception 'unlocked_party_required' using errcode = '42501'; end if;
  live := r.handshake_status = 'accepted_by_both' and r.sender_accepted and r.driver_accepted;
  pos := case when live then private.visible_position(r.id, as_driver) end;
  sharing := live and (
    exists(select 1 from private.trip_tracking_sessions s where s.leg_id = r.matched_leg_id and s.expires_at > clock_timestamp())
    or exists(select 1 from private.tracking_sessions s where s.request_id = r.id and s.expires_at > clock_timestamp()));
  return jsonb_build_object('active', live,
    'position', case when pos is null then null else pos || jsonb_build_object(
      'pickup_latitude', st_y(r.pickup::geometry), 'pickup_longitude', st_x(r.pickup::geometry),
      'dropoff_latitude', st_y(r.dropoff::geometry), 'dropoff_longitude', st_x(r.dropoff::geometry)) end,
    'pickup_recorded', r.handoff_pickup_key is not null, 'delivery_recorded', r.handoff_dropoff_key is not null,
    'driver_sharing', coalesce(sharing, false));
end $$;
revoke all on function public.tracking_for_request(uuid) from public;
grant execute on function public.tracking_for_request(uuid) to authenticated;
