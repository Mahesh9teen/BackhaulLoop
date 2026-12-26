-- Analytics. Additive, read-only.
--
-- * my_analytics(): the caller's own loops as sender and as driver: outcomes, busiest corridors, which weekdays they deliver on, and how long
--   the stages take. Computed from the caller's own rows only.
-- * network_corridors(): the busiest zone pairs across the whole network, shown only when at least 3 different businesses took part in
--   that corridor, so no single business can be read off the aggregate.

create function public.my_analytics(p_tz text default 'UTC') returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  uid text := private.require_uid();
  tz text := coalesce(p_tz, 'UTC');
  result jsonb;
begin
  if not exists (select 1 from pg_timezone_names where name = tz) then raise exception 'invalid_timezone' using errcode = '22023'; end if;
  with mine as (
    select r.id, r.zone_from, r.zone_to, r.payload_kg, r.handshake_status, r.accepted_at, r.picked_up_at, r.delivered_at, r.estimated_delivery_at,
           r.cancelled_by, case when r.owner_id = uid then 'sender' else 'driver' end as role
    from public.delivery_requests r
    left join public.return_legs l on l.id = coalesce(r.matched_leg_id, r.cancelled_leg_id)
    where r.owner_id = uid or l.owner_id = uid
  ), done as (select * from mine where handshake_status = 'delivered')
  select jsonb_build_object(
    'totals', jsonb_build_object(
      'delivered', (select count(*) from done),
      'as_sender', (select count(*) from done where role = 'sender'),
      'as_driver', (select count(*) from done where role = 'driver'),
      'kg_moved', coalesce((select sum(payload_kg) from done), 0),
      'cancelled_by_me', (select count(*) from mine where handshake_status = 'cancelled' and cancelled_by = uid),
      'cancelled_by_them', (select count(*) from mine where handshake_status = 'cancelled' and cancelled_by is distinct from uid)),
    'by_status', coalesce((select jsonb_object_agg(handshake_status, c) from (select handshake_status, count(*) c from mine group by 1) s), '{}'),
    'corridors', coalesce((select jsonb_agg(jsonb_build_object('from', zone_from, 'to', zone_to, 'loops', loops, 'kg', kg) order by loops desc, kg desc, zone_from, zone_to)
      from (select zone_from, zone_to, count(*) loops, sum(payload_kg) kg from done where zone_from is not null and zone_to is not null
            group by 1, 2 order by count(*) desc, sum(payload_kg) desc, zone_from, zone_to limit 5) c), '[]'),
    'weekdays', (select jsonb_agg(coalesce(w.c, 0) order by d.n) from generate_series(1, 7) d(n)
      left join (select extract(isodow from delivered_at at time zone tz)::int n, count(*) c from done where delivered_at is not null group by 1) w on w.n = d.n),
    'timing', jsonb_build_object(
      'avg_wait_seconds', (select round(avg(extract(epoch from picked_up_at - accepted_at))) from done where picked_up_at >= accepted_at),
      'avg_transit_seconds', (select round(avg(extract(epoch from delivered_at - picked_up_at))) from done where delivered_at >= picked_up_at),
      'on_plan_pct', (select round(100.0 * count(*) filter (where delivered_at <= estimated_delivery_at + interval '5 minutes') / nullif(count(*), 0))
                      from done where estimated_delivery_at is not null and delivered_at is not null),
      'timed_loops', (select count(*) from done where picked_up_at is not null and accepted_at is not null))
  ) into result;
  return result;
end
$$;
revoke all on function public.my_analytics(text) from public, anon;
grant execute on function public.my_analytics(text) to authenticated;

create function public.network_corridors() returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  perform private.require_uid();
  return coalesce((
    with d as (
      select r.id, r.zone_from, r.zone_to, r.payload_kg, r.owner_id as sender, l.owner_id as driver
      from public.delivery_requests r left join public.return_legs l on l.id = r.matched_leg_id
      where r.handshake_status = 'delivered' and r.zone_from is not null and r.zone_to is not null),
    corridor as (select zone_from, zone_to, count(*) loops, sum(payload_kg) kg from d group by 1, 2),
    people as (select zone_from, zone_to, count(distinct b) n from d, lateral (values (sender), (driver)) v(b) where b is not null group by 1, 2)
    select jsonb_agg(jsonb_build_object('from', c.zone_from, 'to', c.zone_to, 'loops', c.loops, 'kg', c.kg) order by c.loops desc, c.kg desc, c.zone_from, c.zone_to)
    from (select corridor.* from corridor join people using (zone_from, zone_to) where corridor.loops >= 3 and people.n >= 3
          order by corridor.loops desc, corridor.kg desc, corridor.zone_from, corridor.zone_to limit 8) c), '[]');
end
$$;
revoke all on function public.network_corridors() from public, anon;
grant execute on function public.network_corridors() to authenticated;
