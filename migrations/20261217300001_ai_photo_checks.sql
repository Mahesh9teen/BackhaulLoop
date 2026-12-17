-- AI handoff photo checks: advisory verdicts about a recorded proof photo, written only by the server (service role) and readable
-- only by the two parties to the loop. A verdict never changes a booking, handoff or ledger rule.
--
-- Cost and privacy: at most 30 checks per business per 24 hours; one verdict per recorded photo (a replaced photo needs a new check);
-- verdicts are kept 90 days. The photo itself is never stored here, only the model's structured answer.

create table public.ai_photo_checks (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.delivery_requests(id) on delete cascade,
  stage text not null check (stage in ('pickup', 'delivery')),
  photo_key text not null,
  verdict jsonb not null check (octet_length(verdict::text) <= 4000),
  model_id text not null check (char_length(model_id) between 1 and 200),
  actor_id text not null,
  created_at timestamptz not null default now(),
  unique (request_id, stage, photo_key)
);
create index ai_photo_checks_actor_idx on public.ai_photo_checks(actor_id, created_at desc);
alter table public.ai_photo_checks enable row level security;
-- The subquery is evaluated under the caller's RLS on delivery_requests: only the sender and the unlocked matched driver pass.
create policy "ai_photo_checks_read_parties" on public.ai_photo_checks for select to authenticated
  using (exists(select 1 from public.delivery_requests r where r.id = request_id));
grant select on public.ai_photo_checks to authenticated;

-- Everything the server needs before spending money on a model call, behind one party check.
create function public.ai_photo_context(p_request_id uuid, p_stage text) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid(); r public.delivery_requests; photo text; cached jsonb; used int;
begin
  if p_stage is null or p_stage not in ('pickup', 'delivery') then raise exception 'bad_stage' using errcode = '22023'; end if;
  select * into r from public.delivery_requests where id = p_request_id;
  if not found or r.handshake_status not in ('accepted_by_both', 'delivered') or (r.owner_id <> uid
    and not exists(select 1 from public.return_legs where id = r.matched_leg_id and owner_id = uid)) then
    raise exception 'unlocked_party_required' using errcode = '42501';
  end if;
  photo := case when p_stage = 'pickup' then r.handoff_pickup_key else r.handoff_dropoff_key end;
  select jsonb_build_object('verdict', c.verdict, 'model_id', c.model_id, 'checked_at', c.created_at) into cached
    from public.ai_photo_checks c where c.request_id = r.id and c.stage = p_stage and c.photo_key = photo;
  select count(*) into used from public.ai_photo_checks where actor_id = uid and created_at > now() - interval '24 hours';
  return jsonb_build_object('actor_id', uid, 'key', photo, 'handling_note', r.handling_note, 'payload_kg', r.payload_kg,
    'cached', cached, 'used_today', used, 'daily_limit', 30);
end $$;
revoke all on function public.ai_photo_context(uuid, text) from public;
grant execute on function public.ai_photo_context(uuid, text) to authenticated;

-- Server only (like attest_handoff): the caller is verified by the API route, then this records the verdict for that actor.
create function public.record_ai_photo_check(p_request_id uuid, p_stage text, p_key text, p_actor_id text, p_verdict jsonb, p_model text) returns void
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.delivery_requests; recorded text;
begin
  select * into r from public.delivery_requests where id = p_request_id;
  if not found or r.handshake_status not in ('accepted_by_both', 'delivered') or (r.owner_id is distinct from p_actor_id
    and not exists(select 1 from public.return_legs where id = r.matched_leg_id and owner_id = p_actor_id)) then
    raise exception 'unlocked_party_required' using errcode = '42501';
  end if;
  if p_stage is null or p_stage not in ('pickup', 'delivery') then raise exception 'bad_stage' using errcode = '22023'; end if;
  recorded := case when p_stage = 'pickup' then r.handoff_pickup_key else r.handoff_dropoff_key end;
  if recorded is null or recorded is distinct from p_key then raise exception 'photo_not_recorded' using errcode = '22023'; end if;
  if p_verdict is null or jsonb_typeof(p_verdict) <> 'object' then raise exception 'bad_verdict' using errcode = '22023'; end if;
  if (select count(*) from public.ai_photo_checks where actor_id = p_actor_id and created_at > now() - interval '24 hours') >= 30 then
    raise exception 'ai_daily_limit' using errcode = '54000';
  end if;
  insert into public.ai_photo_checks(request_id, stage, photo_key, verdict, model_id, actor_id)
    values (p_request_id, p_stage, p_key, p_verdict, left(coalesce(p_model, 'unknown'), 200), p_actor_id)
    on conflict (request_id, stage, photo_key) do nothing;
end $$;
revoke all on function public.record_ai_photo_check(uuid, text, text, text, jsonb, text) from public;
grant execute on function public.record_ai_photo_check(uuid, text, text, text, jsonb, text) to service_role;

create or replace function private.purge_expired_ephemeral() returns void
  language sql security definer set search_path = public, pg_temp
as $$
  delete from private.trip_tracking_sessions where expires_at <= clock_timestamp();
  delete from private.tracking_shares where expires_at <= now() - interval '7 days';
  delete from private.preview_log where at < now() - interval '1 day';
  delete from private.channel_verifications where expires_at < now() - interval '1 day' or (sent_at is null and requested_at < now() - interval '7 days');
  delete from public.ai_photo_checks where created_at < now() - interval '90 days';
  delete from public.notifications where created_at < now() - interval '90 days' or (read_at is not null and read_at < now() - interval '30 days');
$$;
