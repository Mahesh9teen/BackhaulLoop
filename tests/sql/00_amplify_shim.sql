-- Test-only stand-in for what the Amplify backend provides: roles, `extensions` schema, auth.uid().
-- auth.uid() reads the `request.jwt.claim.sub` setting, which the test script switches per user.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end $$;

create schema if not exists extensions;
grant usage on schema extensions to anon, authenticated, service_role;
alter database postgres set search_path = "$user", public, extensions;
set search_path = "$user", public, extensions;

create schema if not exists auth;
create or replace function auth.uid() returns text language sql stable as
$$ select nullif(current_setting('request.jwt.claim.sub', true), '') $$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;

grant usage on schema public to anon, authenticated, service_role;
