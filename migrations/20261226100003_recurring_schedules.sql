-- Recurring trips and deliveries. Additive.
--
-- A schedule says "post this saved route (or delivery) every Mon, Wed and Fri at 07:30 Europe/London". Occurrences are created for the next 7 days:
-- when the schedule is saved, when its owner presses Run now, and every night by the scheduled Lambda. One occurrence per schedule per local date
-- (recurring_runs), so running it any number of times never duplicates a post. Schedules are built from the owner's saved route and delivery
-- templates, so the cargo and route rules are exactly the ones the one-off posts already enforce.

create table public.recurring_schedules (
  id                   uuid primary key default gen_random_uuid(),
  owner_id             text not null default auth.uid() references public.producer_profiles (user_id),
  name                 text not null check (char_length(btrim(name)) between 1 and 80),
  kind                 text not null check (kind in ('trip', 'delivery')),
  route_template_id    uuid references public.route_templates (id) on delete cascade,
  delivery_template_id uuid references public.delivery_templates (id) on delete cascade,
  weekdays             smallint[] not null check (cardinality(weekdays) between 1 and 7 and weekdays <@ array[1,2,3,4,5,6,7]::smallint[]),
  local_time           time not null,
  tz                   text not null,
  window_minutes       int not null default 120 check (window_minutes between 15 and 720),
  due_minutes          int not null default 240 check (due_minutes between 15 and 1440),
  active               boolean not null default true,
  last_error           text,
  created_at           timestamptz not null default now(),
  check ((kind = 'trip' and route_template_id is not null and delivery_template_id is null)
      or (kind = 'delivery' and delivery_template_id is not null and route_template_id is null))
);
create index recurring_schedules_owner_idx on public.recurring_schedules (owner_id);
create table public.recurring_runs (
  schedule_id uuid not null references public.recurring_schedules (id) on delete cascade,
  run_date    date not null,
  ref_id      uuid,
  created_at  timestamptz not null default now(),
  primary key (schedule_id, run_date)
);
alter table public.recurring_schedules enable row level security;
alter table public.recurring_runs enable row level security;
create policy "schedules_select_own" on public.recurring_schedules for select to authenticated using (owner_id = (select auth.uid()));
create policy "schedules_delete_own" on public.recurring_schedules for delete to authenticated using (owner_id = (select auth.uid()));
create policy "runs_select_own" on public.recurring_runs for select to authenticated
  using (exists (select 1 from public.recurring_schedules s where s.id = schedule_id and s.owner_id = (select auth.uid())));
grant select, delete on public.recurring_schedules to authenticated;
grant select on public.recurring_runs to authenticated;

-- Creates the occurrences of one schedule that fall in the next 7 days and do not exist yet. Returns how many were created.
create function private.materialize_schedule(p_id uuid) returns int
  language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare
  s public.recurring_schedules;
  d date; ts timestamptz; made int := 0; new_ref uuid; inserted int;
  t public.route_templates; dt public.delivery_templates; snap jsonb; c jsonb;
  pickup_end timestamptz; key uuid;
begin
  select * into s from public.recurring_schedules where id = p_id for update;
  if not found or not s.active then return 0; end if;
  perform private.lock_bookings();
  if s.kind = 'trip' then select * into t from public.route_templates where id = s.route_template_id; else select * into dt from public.delivery_templates where id = s.delivery_template_id; end if;
  for d in select g::date from generate_series((now() at time zone s.tz)::date, (now() at time zone s.tz)::date + 7, interval '1 day') g loop
    if extract(isodow from d)::int <> all (s.weekdays::int[]) then continue; end if;
    ts := (d + s.local_time) at time zone s.tz;
    if ts <= clock_timestamp() + interval '15 minutes' or ts > clock_timestamp() + interval '7 days' then continue; end if;
    insert into public.recurring_runs (schedule_id, run_date) values (s.id, d) on conflict do nothing;
    get diagnostics inserted = row_count;
    if inserted = 0 then continue; end if;
    begin
      if s.kind = 'trip' then
        insert into public.return_legs (owner_id, route, max_detour_meters, capacity_kg, cargo_profile, average_speed_kph, cooperative_id, capacity_m3, depart_at)
          values (s.owner_id, t.route, t.max_detour_meters, t.capacity_kg, t.cargo_profile, t.average_speed_kph, t.cooperative_id, t.capacity_m3, ts) returning id into new_ref;
        for c in select value from jsonb_array_elements(t.compartment_snapshot) loop
          insert into public.cargo_compartments (leg_id, label, kind, capacity_kg, capacity_m3)
            values (new_ref, c->>'label', c->>'kind', (c->>'capacity_kg')::numeric, (c->>'capacity_m3')::numeric);
        end loop;
      else
        snap := dt.snapshot; pickup_end := ts + make_interval(mins => s.window_minutes);
        key := md5(s.id::text || d::text)::uuid;
        insert into public.delivery_requests (owner_id, pickup, dropoff, payload_kg, handling_note, cargo_profile, cooperative_id, volume_m3, required_compartment,
            handling_minutes, require_verified_photos, require_loading_check, require_recipient_code, pickup_window_start, pickup_window_end, delivery_due_at, delivery_template_id, plan_post_key)
          values (s.owner_id, (snap->>'pickup')::geography, (snap->>'dropoff')::geography, (snap->>'payload_kg')::numeric, snap->>'handling_note', (snap->>'cargo_profile')::vector,
            (snap->>'cooperative_id')::uuid, (snap->>'volume_m3')::numeric, snap->>'required_compartment', (snap->>'handling_minutes')::int,
            (snap->>'require_verified_photos')::boolean, (snap->>'require_loading_check')::boolean, (snap->>'require_recipient_code')::boolean,
            ts, pickup_end, pickup_end + make_interval(mins => s.due_minutes), dt.id, key) returning id into new_ref;
      end if;
      update public.recurring_runs set ref_id = new_ref where schedule_id = s.id and run_date = d;
      made := made + 1;
    exception when others then
      delete from public.recurring_runs where schedule_id = s.id and run_date = d;
      update public.recurring_schedules set last_error = left(sqlerrm, 200) where id = s.id;
      return made;
    end;
  end loop;
  if made > 0 then update public.recurring_schedules set last_error = null where id = s.id; end if;
  return made;
end
$$;
revoke all on function private.materialize_schedule(uuid) from public;

create function public.create_recurring_schedule(p_kind text, p_template_id uuid, p_name text, p_weekdays int[], p_local_time time, p_tz text,
  p_window_minutes int default 120, p_due_minutes int default 240) returns uuid
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); new_id uuid; days smallint[];
begin
  if p_kind not in ('trip', 'delivery') then raise exception 'invalid_kind' using errcode = '22023'; end if;
  if not exists (select 1 from pg_timezone_names where name = p_tz) then raise exception 'invalid_timezone' using errcode = '22023'; end if;
  select coalesce(array_agg(distinct x::smallint order by x::smallint), '{}') into days from unnest(coalesce(p_weekdays, '{}')) x where x between 1 and 7;
  if cardinality(days) = 0 then raise exception 'weekdays_required' using errcode = '22023'; end if;
  if (select count(*) from public.recurring_schedules where owner_id = uid) >= 10 then raise exception 'too_many_schedules' using errcode = '54000'; end if;
  if p_kind = 'trip' and not exists (select 1 from public.route_templates where id = p_template_id and owner_id = uid) then raise exception 'template_not_found' using errcode = '42501'; end if;
  if p_kind = 'delivery' and not exists (select 1 from public.delivery_templates where id = p_template_id and owner_id = uid) then raise exception 'template_not_found' using errcode = '42501'; end if;
  insert into public.recurring_schedules (owner_id, name, kind, route_template_id, delivery_template_id, weekdays, local_time, tz, window_minutes, due_minutes)
    values (uid, btrim(p_name), p_kind, case when p_kind = 'trip' then p_template_id end, case when p_kind = 'delivery' then p_template_id end,
            days, p_local_time, p_tz, p_window_minutes, p_due_minutes) returning id into new_id;
  perform private.materialize_schedule(new_id);
  return new_id;
end
$$;
revoke all on function public.create_recurring_schedule(text, uuid, text, int[], time, text, int, int) from public, anon;
grant execute on function public.create_recurring_schedule(text, uuid, text, int[], time, text, int, int) to authenticated;

create function public.set_recurring_active(p_id uuid, p_active boolean) returns void
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid();
begin
  update public.recurring_schedules set active = p_active where id = p_id and owner_id = uid;
  if not found then raise exception 'schedule_not_found' using errcode = '42501'; end if;
  if p_active then perform private.materialize_schedule(p_id); end if;
end
$$;
revoke all on function public.set_recurring_active(uuid, boolean) from public, anon;
grant execute on function public.set_recurring_active(uuid, boolean) to authenticated;

-- "Run now": the caller's own schedules.
create function public.run_my_recurring() returns int
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); r record; total int := 0;
begin
  for r in select id from public.recurring_schedules where owner_id = uid and active loop total := total + private.materialize_schedule(r.id); end loop;
  return total;
end
$$;
revoke all on function public.run_my_recurring() from public, anon;
grant execute on function public.run_my_recurring() to authenticated;

-- The nightly job: every active schedule. Server role only.
create function public.run_recurring_schedules(p_max int default 500) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare r record; total int := 0; n int := 0;
begin
  for r in select id from public.recurring_schedules where active order by created_at limit greatest(1, least(coalesce(p_max, 500), 2000)) loop
    total := total + private.materialize_schedule(r.id); n := n + 1;
  end loop;
  return jsonb_build_object('schedules', n, 'created', total);
end
$$;
revoke all on function public.run_recurring_schedules(int) from public, anon, authenticated;
grant execute on function public.run_recurring_schedules(int) to service_role;

-- Erasure: schedules go with the person's templates; requests posted from a template must stop pointing at it first (the older
-- foreign key had no ON DELETE action, so deleting the template of a delivered request used to fail).
create or replace function public.erase_account_data(p_user text) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare result jsonb;
begin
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
