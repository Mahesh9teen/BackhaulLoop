-- Data portability and account erasure. Additive.
--
-- * export_my_data(): everything the signed-in account owns, as one JSON document. It never includes another party's contact
--   details, coordinates, notes or photos; loops you drove for others appear only as zones, weight, price and status.
-- * erase_account_data(user): server-only. Refuses while a loop is confirmed and in flight, cancels proposed loops (the other side is
--   notified), deletes personal and operational data, and returns the S3 photo keys for the app server to delete. Rows other
--   businesses depend on (delivered or cancelled loops, platform fee records, closed trip legs) stay but are anonymised: the profile
--   becomes a tombstone, free-text notes are removed and delivery coordinates are rounded to roughly 1 km.

create function public.export_my_data() returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid();
begin
  return jsonb_build_object(
    'exported_at', now(),
    'account_id', uid,
    'profile', (select to_jsonb(p) from public.producer_profiles p where p.user_id = uid),
    'contact', (select to_jsonb(c) from public.account_contacts c where c.user_id = uid),
    'trips', coalesce((select jsonb_agg(to_jsonb(l) - 'route' - 'cargo_profile' || jsonb_build_object(
        'route_geojson', extensions.st_asgeojson(l.route::extensions.geometry)::jsonb) order by l.created_at)
      from public.return_legs l where l.owner_id = uid), '[]'),
    'deliveries_sent', coalesce((select jsonb_agg(to_jsonb(r) - 'pickup' - 'dropoff' - 'cargo_profile' || jsonb_build_object(
        'pickup', jsonb_build_object('lat', extensions.st_y(r.pickup::extensions.geometry), 'lng', extensions.st_x(r.pickup::extensions.geometry)),
        'dropoff', jsonb_build_object('lat', extensions.st_y(r.dropoff::extensions.geometry), 'lng', extensions.st_x(r.dropoff::extensions.geometry))) order by r.created_at)
      from public.delivery_requests r where r.owner_id = uid), '[]'),
    'deliveries_driven', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'zone_from', r.zone_from, 'zone_to', r.zone_to,
        'payload_kg', r.payload_kg, 'status', r.handshake_status, 'loop_price_usd', r.loop_price_usd, 'delivered_at', r.delivered_at,
        'created_at', r.created_at) order by r.created_at)
      from public.delivery_requests r join public.return_legs l on l.id = coalesce(r.matched_leg_id, r.cancelled_leg_id)
      where l.owner_id = uid and r.owner_id <> uid), '[]'),
    'savings_ledger', coalesce((select jsonb_agg(to_jsonb(s) order by s.created_at) from public.savings_ledger s where s.business_id = uid), '[]'),
    'monthly_rollups', coalesce((select jsonb_agg(to_jsonb(m) order by m.month) from public.ledger_rollups m where m.business_id = uid), '[]'),
    'statements', coalesce((select jsonb_agg(to_jsonb(s) order by s.issued_at) from public.statements s where s.business_id = uid), '[]'),
    'platform_fees', coalesce((select jsonb_agg(to_jsonb(f) order by f.request_id) from public.platform_fees f where uid in (f.sender_id, f.driver_id)), '[]'),
    'notifications', coalesce((select jsonb_agg(to_jsonb(n) order by n.created_at) from public.notifications n where n.recipient_id = uid), '[]'),
    'notification_channels', coalesce((select jsonb_agg(to_jsonb(c) - 'p256dh' - 'auth_secret' order by c.created_at)
      from public.notification_channels c where c.user_id = uid), '[]'),
    'route_templates', coalesce((select jsonb_agg(to_jsonb(t) - 'route' - 'cargo_profile' order by t.created_at)
      from public.route_templates t where t.owner_id = uid), '[]'),
    'delivery_templates', coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at) from public.delivery_templates t where t.owner_id = uid), '[]'),
    'exceptions_reported', coalesce((select jsonb_agg(to_jsonb(e) order by e.created_at) from public.delivery_exceptions e where e.reporter_id = uid), '[]'),
    'pilot_observations', coalesce((select jsonb_agg(to_jsonb(o) order by o.created_at) from public.pilot_observations o where o.owner_id = uid), '[]'),
    'validation_experiments', coalesce((select jsonb_agg(to_jsonb(v) order by v.created_at) from public.validation_experiments v where v.owner_id = uid), '[]'),
    'cooperatives', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'owner', c.owner_id = uid, 'joined_at', m.joined_at))
      from public.cooperative_members m join public.cooperatives c on c.id = m.cooperative_id where m.user_id = uid), '[]')
  );
end
$$;
revoke all on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;

create function public.erase_account_data(p_user text) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  keys text[];
  cancelled int;
  active int;
  my_requests uuid[];
begin
  if p_user is null or btrim(p_user) = '' then raise exception 'user_required' using errcode = '22023'; end if;
  perform private.lock_bookings();

  select count(*) into active from public.delivery_requests r
  where r.handshake_status = 'accepted_by_both'
    and (r.owner_id = p_user or r.matched_leg_id in (select id from public.return_legs where owner_id = p_user));
  if active > 0 then raise exception 'active_loops' using errcode = '22023', detail = active::text; end if;

  -- Proposed loops end here; the trigger tells the other side.
  update public.delivery_requests r
     set cancelled_leg_id = r.matched_leg_id, matched_leg_id = null, handshake_status = 'cancelled', cancelled_at = now(),
         cancelled_by = p_user, cancellation_reason = 'The other business closed their account'
   where r.handshake_status = 'proposed'
     and (r.owner_id = p_user or r.matched_leg_id in (select id from public.return_legs where owner_id = p_user));
  get diagnostics cancelled = row_count;

  select coalesce(array_agg(id), '{}') into my_requests from public.delivery_requests where owner_id = p_user;

  -- Photos: everything the account recorded, plus all evidence on its own loops.
  select coalesce(array_agg(distinct k), '{}') into keys from (
    select photo_key as k from private.verified_photos where actor_id = p_user or request_id = any (my_requests)
    union all select photo_key from public.ai_photo_checks where actor_id = p_user or request_id = any (my_requests)
    union all select handoff_pickup_key from public.delivery_requests where owner_id = p_user and handoff_pickup_key is not null
    union all select handoff_dropoff_key from public.delivery_requests where owner_id = p_user and handoff_dropoff_key is not null
  ) s;
  delete from private.verified_photos where actor_id = p_user or request_id = any (my_requests);
  delete from public.ai_photo_checks where actor_id = p_user or request_id = any (my_requests);
  update public.delivery_requests set handoff_pickup_key = null where handoff_pickup_key = any (keys);
  update public.delivery_requests set handoff_dropoff_key = null where handoff_dropoff_key = any (keys);

  -- Cooperatives: hand ownership to the longest-standing other member, otherwise dissolve.
  update public.cooperatives c set owner_id = (select m.user_id from public.cooperative_members m
      where m.cooperative_id = c.id and m.user_id <> p_user order by m.joined_at limit 1)
   where c.owner_id = p_user and exists (select 1 from public.cooperative_members m where m.cooperative_id = c.id and m.user_id <> p_user);
  delete from public.cooperative_members where user_id = p_user;
  update public.return_legs set cooperative_id = null where cooperative_id in (select id from public.cooperatives where owner_id = p_user);
  update public.delivery_requests set cooperative_id = null where cooperative_id in (select id from public.cooperatives where owner_id = p_user);
  delete from public.cooperative_invites where cooperative_id in (select id from public.cooperatives where owner_id = p_user);
  delete from public.cooperatives where owner_id = p_user;

  -- Personal and operational data.
  delete from private.phone_otps where user_id = p_user;
  delete from private.phone_otp_sends where user_id = p_user;
  delete from public.account_contacts where user_id = p_user;
  delete from public.notifications where recipient_id = p_user;
  delete from public.notification_channels where user_id = p_user;
  delete from public.delivery_templates where owner_id = p_user;
  delete from public.route_templates where owner_id = p_user;
  delete from public.pilot_observations where owner_id = p_user;
  delete from public.validation_history where owner_id = p_user;
  delete from public.validation_experiments where owner_id = p_user;
  delete from public.delivery_exceptions where reporter_id = p_user;
  delete from public.savings_ledger where business_id = p_user;
  delete from public.ledger_rollups where business_id = p_user;
  delete from public.statements where business_id = p_user;
  delete from private.tracking_shares where created_by = p_user;
  delete from private.tracking_sessions where driver_id = p_user;
  delete from private.trip_tracking_sessions where driver_id = p_user;

  -- Open work disappears; loops other businesses depend on are anonymised in place.
  delete from public.delivery_requests where owner_id = p_user and handshake_status = 'pending';
  update public.delivery_requests
     set handling_note = '[removed]',
         pickup = extensions.st_snaptogrid(pickup::extensions.geometry, 0.01)::extensions.geography,
         dropoff = extensions.st_snaptogrid(dropoff::extensions.geometry, 0.01)::extensions.geography
   where owner_id = p_user;
  delete from public.cargo_compartments where leg_id in (
    select l.id from public.return_legs l where l.owner_id = p_user
      and not exists (select 1 from public.delivery_requests r where l.id in (r.matched_leg_id, r.cancelled_leg_id)));
  delete from public.return_legs l where l.owner_id = p_user
    and not exists (select 1 from public.delivery_requests r where l.id in (r.matched_leg_id, r.cancelled_leg_id));
  update public.return_legs set status = 'closed' where owner_id = p_user;
  update public.producer_profiles set business_name = 'Closed account' where user_id = p_user;

  return jsonb_build_object('photo_keys', to_jsonb(keys), 'cancelled_loops', cancelled);
end
$$;
revoke all on function public.erase_account_data(text) from public, anon, authenticated;
grant execute on function public.erase_account_data(text) to service_role;

-- Lets the app server learn the id behind a caller's token (the token is verified by the database, never decoded by the app).
create function public.my_account_id() returns text
  language sql stable security definer set search_path = public, pg_temp
as $$ select private.require_uid() $$;
revoke all on function public.my_account_id() from public, anon;
grant execute on function public.my_account_id() to authenticated;
