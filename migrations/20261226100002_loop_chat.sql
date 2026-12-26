-- Matched-party chat. Additive.
--
-- A conversation exists only inside one loop and only between its two businesses. It opens when both sides have accepted (so exact addresses are
-- already shared) and closes 7 days after delivery. Messages are append-only, 1 to 500 characters, and rate limited. Nobody else can read them,
-- including a rival who knows the loop id.

create table public.loop_messages (
  id         bigint generated always as identity primary key,
  request_id uuid not null references public.delivery_requests(id) on delete cascade,
  sender_id  text not null,
  body       text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default clock_timestamp()
);
create index loop_messages_request_idx on public.loop_messages (request_id, id);
create table public.loop_chat_reads (
  request_id   uuid not null references public.delivery_requests(id) on delete cascade,
  user_id      text not null,
  last_read_id bigint not null default 0,
  primary key (request_id, user_id)
);
alter table public.loop_messages enable row level security;
alter table public.loop_chat_reads enable row level security;

-- Is this person a party to a loop whose chat is open? (confirmed and in progress, or delivered less than 7 days ago)
create function private.chat_open_for(p_request uuid, p_user text) returns boolean
  language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from private.loop_parties(p_request) p
    where p_user in (p.sender, p.driver)
      and (p.status = 'accepted_by_both' or (p.status = 'delivered' and p.delivered_at > now() - interval '7 days')))
$$;
revoke all on function private.chat_open_for(uuid, text) from public;

-- Reading stays possible for the two parties of any loop that ever opened a chat (so history survives cancellation or the 7-day close).
create function private.is_party_of(p_request uuid, p_user text) returns boolean
  language sql stable security definer set search_path = public, pg_temp
as $$ select exists (select 1 from private.loop_parties(p_request) p where p_user in (p.sender, p.driver)) $$;
revoke all on function private.is_party_of(uuid, text) from public;

-- The only form row-level security may call: it can only ever answer for the caller.
create function private.i_am_party_of(p_request uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp
as $$ select private.is_party_of(p_request, auth.uid()) $$;
revoke all on function private.i_am_party_of(uuid) from public;
grant execute on function private.i_am_party_of(uuid) to authenticated;

create policy "messages_read_parties" on public.loop_messages for select to authenticated
  using (private.i_am_party_of(request_id));
create policy "chat_reads_own" on public.loop_chat_reads for select to authenticated using (user_id = (select auth.uid()));
grant select on public.loop_messages, public.loop_chat_reads to authenticated;

create function public.send_loop_message(p_request_id uuid, p_body text) returns bigint
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  uid text := private.require_uid();
  clean text := btrim(coalesce(p_body, ''));
  new_id bigint;
begin
  if not private.is_party_of(p_request_id, uid) then raise exception 'not_a_party' using errcode = '42501'; end if;
  if not private.chat_open_for(p_request_id, uid) then raise exception 'chat_closed' using errcode = '22023'; end if;
  if char_length(clean) not between 1 and 500 then raise exception 'invalid_message' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('chat:' || p_request_id::text || uid, 0));
  if (select count(*) from public.loop_messages where request_id = p_request_id and sender_id = uid and created_at > clock_timestamp() - interval '1 hour') >= 30 then
    raise exception 'chat_rate_limited' using errcode = '54000';
  end if;
  insert into public.loop_messages (request_id, sender_id, body) values (p_request_id, uid, clean) returning id into new_id;
  insert into public.loop_chat_reads (request_id, user_id, last_read_id) values (p_request_id, uid, new_id)
    on conflict (request_id, user_id) do update set last_read_id = greatest(public.loop_chat_reads.last_read_id, excluded.last_read_id);
  return new_id;
end
$$;
revoke all on function public.send_loop_message(uuid, text) from public, anon;
grant execute on function public.send_loop_message(uuid, text) to authenticated;

create function public.mark_loop_chat_read(p_request_id uuid) returns void
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid text := private.require_uid();
begin
  if not private.is_party_of(p_request_id, uid) then raise exception 'not_a_party' using errcode = '42501'; end if;
  insert into public.loop_chat_reads (request_id, user_id, last_read_id)
    values (p_request_id, uid, coalesce((select max(id) from public.loop_messages where request_id = p_request_id), 0))
    on conflict (request_id, user_id) do update set last_read_id = greatest(public.loop_chat_reads.last_read_id, excluded.last_read_id);
end
$$;
revoke all on function public.mark_loop_chat_read(uuid) from public, anon;
grant execute on function public.mark_loop_chat_read(uuid) to authenticated;

-- Unread counts per loop for the caller (only other people's messages after what they last read).
create function public.loop_chat_unread() returns table (request_id uuid, unread bigint)
  language sql stable security definer set search_path = public, pg_temp
as $$
  select m.request_id, count(*)
  from public.loop_messages m
  left join public.loop_chat_reads r on r.request_id = m.request_id and r.user_id = (select private.require_uid())
  where m.sender_id <> (select private.require_uid()) and m.id > coalesce(r.last_read_id, 0)
    and private.is_party_of(m.request_id, (select private.require_uid()))
  group by m.request_id
$$;
revoke all on function public.loop_chat_unread() from public, anon;
grant execute on function public.loop_chat_unread() to authenticated;

-- Account erasure removes the person's own messages and read markers; the other side keeps theirs.
create or replace function public.erase_account_data(p_user text) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp
as $$
declare result jsonb;
begin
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
