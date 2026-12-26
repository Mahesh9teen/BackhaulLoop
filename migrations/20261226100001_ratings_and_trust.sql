-- Ratings and trust. Additive.
--
-- After a delivery, each side can rate the other once (1 to 5 stars, a few fixed tags, an optional short comment) within 14 days.
-- Trust is shown as facts, not a made-up score: loops completed, an average only once there are at least 3 ratings, the most common tags,
-- and how many loops that business cancelled. A business can read the trust summary only of itself or of someone it shares a loop with,
-- so the network cannot be scraped for reputations.

-- The two sides of a loop. The sender owns the request; the driver owns the matched (or, if cancelled, the formerly matched) leg.
create function private.loop_parties(p_request uuid)
  returns table (sender text, driver text, status text, delivered_at timestamptz)
  language sql stable security definer set search_path = public, pg_temp
as $$
  select r.owner_id, l.owner_id, r.handshake_status, r.delivered_at
  from public.delivery_requests r
  left join public.return_legs l on l.id = coalesce(r.matched_leg_id, r.cancelled_leg_id)
  where r.id = p_request
$$;
revoke all on function private.loop_parties(uuid) from public;

create table public.loop_ratings (
  request_id uuid not null references public.delivery_requests(id) on delete cascade,
  rater_id   text not null,
  ratee_id   text not null,
  stars      smallint not null check (stars between 1 and 5),
  tags       text[] not null default '{}' check (cardinality(tags) <= 4),
  comment    text check (comment is null or char_length(comment) between 1 and 300),
  created_at timestamptz not null default now(),
  primary key (request_id, rater_id),
  check (rater_id <> ratee_id)
);
create index loop_ratings_ratee_idx on public.loop_ratings (ratee_id);
alter table public.loop_ratings enable row level security;
create policy "ratings_select_parties" on public.loop_ratings for select to authenticated
  using (rater_id = (select auth.uid()) or ratee_id = (select auth.uid()));
grant select on public.loop_ratings to authenticated;

-- One rating per person per delivered loop. Every write goes through here.
create function public.rate_loop(p_request_id uuid, p_stars int, p_tags text[], p_comment text) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  uid text := private.require_uid();
  parties record;
  clean_tags text[] := coalesce((select array_agg(distinct t) from unnest(coalesce(p_tags, '{}')) t), '{}');
  clean_comment text := nullif(btrim(coalesce(p_comment, '')), '');
  ratee text;
begin
  select * into parties from private.loop_parties(p_request_id);
  if not found or uid not in (parties.sender, parties.driver) then raise exception 'not_a_party' using errcode = '42501'; end if;
  if parties.status <> 'delivered' then raise exception 'not_delivered' using errcode = '22023'; end if;
  if parties.delivered_at < now() - interval '14 days' then raise exception 'rating_window_closed' using errcode = '22023'; end if;
  if p_stars is null or p_stars not between 1 and 5 then raise exception 'invalid_stars' using errcode = '22023'; end if;
  if cardinality(clean_tags) > 4 or exists (select 1 from unnest(clean_tags) t where t not in
    ('on_time', 'careful_handling', 'friendly', 'clear_instructions', 'accurate_description', 'late', 'damaged', 'hard_to_reach')) then
    raise exception 'invalid_tags' using errcode = '22023';
  end if;
  if clean_comment is not null and char_length(clean_comment) > 300 then raise exception 'comment_too_long' using errcode = '22023'; end if;
  ratee := case when uid = parties.sender then parties.driver else parties.sender end;
  if ratee is null or ratee = uid then raise exception 'not_a_party' using errcode = '42501'; end if;
  begin
    insert into public.loop_ratings (request_id, rater_id, ratee_id, stars, tags, comment)
    values (p_request_id, uid, ratee, p_stars, clean_tags, clean_comment);
  exception when unique_violation then raise exception 'already_rated' using errcode = '23505';
  end;
  return jsonb_build_object('rated', true);
end
$$;
revoke all on function public.rate_loop(uuid, int, text[], text) from public, anon;
grant execute on function public.rate_loop(uuid, int, text[], text) to authenticated;

-- Facts about a business, for itself or anyone it shares a loop with.
create function public.trust_summary(p_user text) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  uid text := private.require_uid();
  n int; avg_stars numeric; completed int; cancelled int; tag_list jsonb; since timestamptz;
begin
  if p_user is distinct from uid and not exists (
    select 1 from public.delivery_requests r join public.return_legs l on l.id = coalesce(r.matched_leg_id, r.cancelled_leg_id)
    where (r.owner_id = uid and l.owner_id = p_user) or (r.owner_id = p_user and l.owner_id = uid)) then
    raise exception 'not_visible' using errcode = '42501';
  end if;
  select count(*), avg(stars) into n, avg_stars from public.loop_ratings where ratee_id = p_user;
  select count(*) into completed from public.delivery_requests r left join public.return_legs l on l.id = r.matched_leg_id
    where r.handshake_status = 'delivered' and p_user in (r.owner_id, l.owner_id);
  select count(*) into cancelled from public.delivery_requests where handshake_status = 'cancelled' and cancelled_by = p_user;
  select coalesce(jsonb_agg(t.tag order by t.c desc, t.tag), '[]') into tag_list from (
    select tag, count(*) c from public.loop_ratings, unnest(tags) tag where ratee_id = p_user and stars >= 4 and tag in ('on_time', 'careful_handling', 'friendly', 'clear_instructions', 'accurate_description')
    group by tag having count(*) >= 2 order by c desc, tag limit 3) t;
  select created_at into since from public.producer_profiles where user_id = p_user;
  return jsonb_build_object('rating_count', n, 'average_stars', case when n >= 3 then round(avg_stars, 1) end,
    'loops_completed', completed, 'loops_cancelled', cancelled, 'top_tags', tag_list, 'member_since', since);
end
$$;
revoke all on function public.trust_summary(text) from public, anon;
grant execute on function public.trust_summary(text) to authenticated;

-- The other side of one of my loops, as trust facts only (no id, no name): lets a business weigh a proposal before accepting it.
create function public.counterparty_trust(p_request_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); parties record; other text;
begin
  select * into parties from private.loop_parties(p_request_id);
  if not found or uid not in (parties.sender, parties.driver) then raise exception 'not_a_party' using errcode = '42501'; end if;
  other := case when uid = parties.sender then parties.driver else parties.sender end;
  if other is null then raise exception 'no_counterparty' using errcode = '22023'; end if;
  return jsonb_build_object('role', case when other = parties.driver then 'driver' else 'sender' end, 'trust', public.trust_summary(other));
end
$$;
revoke all on function public.counterparty_trust(uuid) from public, anon;
grant execute on function public.counterparty_trust(uuid) to authenticated;
-- Account erasure also removes every rating the person gave or received, so no trace of them is left in other businesses' trust summaries.
create or replace function public.erase_account_data(p_user text) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare result jsonb;
begin
  result := public.erase_account_data_core(p_user);
  delete from private.account_emails where user_id = p_user;
  delete from public.loop_ratings where rater_id = p_user or ratee_id = p_user;
  return result;
end
$$;
revoke all on function public.erase_account_data(text) from public, anon, authenticated;
grant execute on function public.erase_account_data(text) to service_role;
