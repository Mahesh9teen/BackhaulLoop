-- Live feasibility preview (before posting a delivery) and corridor opportunity radar (before/after posting a trip).
--
-- Both reuse the exact booking evaluator, private.evaluate_legs(), so a preview can never disagree with a real booking.
-- A hypothetical row is inserted inside a sub-transaction that is always rolled back; local variables survive the rollback.
-- The 'bhl.preview' setting stops the instant-matching trigger from ever acting on a hypothetical row.

-- Hypothetical-row previews accept caller-chosen geometry, so they are throttled per user and return only coarse figures;
-- exact distances, route-dependent timings and per-request earnings would let repeated probes triangulate other businesses' private data.
create table private.preview_log (user_id text not null, at timestamptz not null default clock_timestamp());
create index preview_log_user_idx on private.preview_log(user_id, at);
alter table private.preview_log enable row level security;
revoke all on private.preview_log from public, anon, authenticated;

create function private.preview_throttle(p_uid text) returns void
  language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if (select count(*) from private.preview_log where user_id = p_uid and at > clock_timestamp() - interval '10 minutes') >= 60 then
    raise exception 'preview_rate_limited' using errcode = '54000';
  end if;
  insert into private.preview_log(user_id) values (p_uid);
end $$;
revoke all on function private.preview_throttle(text) from public;

create function public.preview_request_feasibility(
  p_pickup text, p_dropoff text, p_payload_kg numeric, p_cargo_profile text,
  p_volume_m3 numeric default null, p_required_compartment text default 'any',
  p_pickup_window_start timestamptz default null, p_pickup_window_end timestamptz default null,
  p_delivery_due_at timestamptz default null, p_handling_minutes int default 10, p_cooperative_id uuid default null
) returns jsonb
  language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare uid text := private.require_uid(); rid uuid := gen_random_uuid(); result jsonb;
begin
  if not exists(select 1 from public.producer_profiles where user_id = uid) then
    raise exception 'profile_required' using errcode = '42501';
  end if;
  perform private.preview_throttle(uid);
  perform set_config('bhl.preview', 'on', true);
  begin
    insert into public.delivery_requests(id, owner_id, pickup, dropoff, payload_kg, handling_note, cargo_profile, volume_m3,
      required_compartment, pickup_window_start, pickup_window_end, delivery_due_at, handling_minutes, cooperative_id)
    values(rid, uid, p_pickup::geography, p_dropoff::geography, p_payload_kg, 'preview', p_cargo_profile::vector, p_volume_m3,
      coalesce(p_required_compartment, 'any'), p_pickup_window_start, p_pickup_window_end, p_delivery_due_at,
      coalesce(p_handling_minutes, 10), p_cooperative_id);
    with e as materialized (select * from private.evaluate_legs(rid)),
    best as (select * from e where cardinality(reasons) = 0 order by score, leg_id limit 1),
    rejected as (select reason, count(*) as count from e cross join lateral unnest(reasons) reason group by reason)
    select jsonb_build_object(
      'checked', (select count(*) from e),
      'safe_matches', (select count(*) from e where cardinality(reasons) = 0),
      'best', (select jsonb_build_object('courier_quote', round(courier_quote), 'loop_price', round(loop_price),
        'sender_saves', round(sender_saves)) from best),
      'rejections', coalesce((select jsonb_agg(to_jsonb(rejected) order by reason) from rejected), '[]'::jsonb)
    ) into result;
    raise exception 'preview_rollback';
  exception when others then
    if sqlerrm <> 'preview_rollback' then raise; end if;
  end;
  perform set_config('bhl.preview', 'off', true);
  return result;
end $$;

-- Pending deliveries from other businesses that fit one leg: zone labels, weight and whole-dollar earnings only.
create function private.leg_opportunities(p_leg_id uuid)
  returns table(zone_from text, zone_to text, payload_kg numeric, driver_earns numeric)
  language sql stable security definer set search_path = public, extensions, pg_temp
as $$
  select r.zone_from, r.zone_to, r.payload_kg, round(e.driver_earns)
  from public.return_legs l
  join public.delivery_requests r on r.handshake_status = 'pending' and r.matched_leg_id is null and r.owner_id <> l.owner_id
    and r.cooperative_id is not distinct from l.cooperative_id
    and st_dwithin(l.route, r.pickup, l.max_detour_meters) and st_dwithin(l.route, r.dropoff, l.max_detour_meters)
  cross join lateral private.evaluate_legs(r.id) e
  where l.id = p_leg_id and e.leg_id = l.id and cardinality(e.reasons) = 0
  order by e.driver_earns desc, r.created_at
  limit 20
$$;
revoke all on function private.leg_opportunities(uuid) from public;

create function private.radar_report(p_leg_id uuid) returns jsonb
  language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object('count', count(*), 'potential_earnings_usd', coalesce(sum(driver_earns), 0),
    'opportunities', coalesce(jsonb_agg(to_jsonb(o) order by driver_earns desc), '[]'::jsonb))
  from private.leg_opportunities(p_leg_id) o
$$;
revoke all on function private.radar_report(uuid) from public;

create function public.corridor_radar_for_leg(p_leg_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  if not exists(select 1 from public.return_legs where id = p_leg_id and owner_id = private.require_uid() and status = 'open') then
    raise exception 'leg_not_found' using errcode = '42501';
  end if;
  return private.radar_report(p_leg_id);
end $$;

create function public.corridor_radar_preview(
  p_route text, p_max_detour_meters int, p_capacity_kg numeric, p_cargo_profile text, p_depart_at timestamptz,
  p_average_speed_kph numeric default 30, p_capacity_m3 numeric default null, p_cooperative_id uuid default null
) returns jsonb
  language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare uid text := private.require_uid(); lid uuid := gen_random_uuid(); result jsonb;
begin
  if not exists(select 1 from public.producer_profiles where user_id = uid) then
    raise exception 'profile_required' using errcode = '42501';
  end if;
  perform private.preview_throttle(uid);
  perform set_config('bhl.preview', 'on', true);
  begin
    insert into public.return_legs(id, owner_id, route, max_detour_meters, capacity_kg, cargo_profile, depart_at,
      average_speed_kph, capacity_m3, cooperative_id)
    values(lid, uid, p_route::geography, p_max_detour_meters, p_capacity_kg, p_cargo_profile::vector, p_depart_at,
      coalesce(p_average_speed_kph, 30), p_capacity_m3, p_cooperative_id);
    result := private.radar_report(lid);
    raise exception 'preview_rollback';
  exception when others then
    if sqlerrm <> 'preview_rollback' then raise; end if;
  end;
  perform set_config('bhl.preview', 'off', true);
  return result;
end $$;

revoke all on function public.preview_request_feasibility(text, text, numeric, text, numeric, text, timestamptz, timestamptz, timestamptz, int, uuid),
  public.corridor_radar_for_leg(uuid),
  public.corridor_radar_preview(text, int, numeric, text, timestamptz, numeric, numeric, uuid) from public;
grant execute on function public.preview_request_feasibility(text, text, numeric, text, numeric, text, timestamptz, timestamptz, timestamptz, int, uuid),
  public.corridor_radar_for_leg(uuid),
  public.corridor_radar_preview(text, int, numeric, text, timestamptz, numeric, numeric, uuid) to authenticated;
