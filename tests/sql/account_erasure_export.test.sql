-- Data export and account erasure tests: export is owner-only and never leaks another party's data; erasure is server-only, refuses
-- while a loop is confirmed, cancels proposed loops, removes personal data and anonymises what other businesses depend on. Rolled back.
\set ON_ERROR_STOP on
set search_path = "$user", public, extensions;

drop schema if exists t cascade;
create schema t;
grant usage on schema t to public;
create function t.as_user(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(uid, ''), false);
  execute case when uid is null then 'set role anon' else 'set role authenticated' end;
end $$;
create function t.assert(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'ASSERTION FAILED: %', msg; end if; end $$;
create function t.raises(stmt text, needle text) returns boolean language plpgsql as $$
begin execute stmt; return false;
exception when others then return position(needle in sqlerrm) > 0; end $$;
grant execute on all functions in schema t to public;

begin;
insert into public.producer_profiles (user_id, business_name, vehicle_type) values
  ('er-a', 'SYNTHETIC er-a bakery', 'ambient_van'), ('er-b', 'SYNTHETIC er-b farm', 'ambient_van'), ('er-c', 'SYNTHETIC er-c rival', 'ambient_van');
insert into public.account_contacts (user_id, full_name, business_name, phone_e164, terms_accepted_at) values
  ('er-a', 'SYNTHETIC Alice', 'SYNTHETIC er-a bakery', '+15035550101', now()),
  ('er-b', 'SYNTHETIC Bob', 'SYNTHETIC er-b farm', '+15035550102', now());
insert into public.notification_channels (user_id, channel, address) values ('er-a', 'email', 'er-a@example.test');
insert into public.return_legs (id, owner_id, route, max_detour_meters, capacity_kg, cargo_profile, depart_at) values
  ('e1000000-0000-0000-0000-0000000000b1', 'er-b', 'SRID=4326;LINESTRING(-95.40 29.76, -95.36 29.77, -95.32 29.78)', 800, 100, '[0.3,0.6,0.6,0.6,0.3,0.2,0.5,0.4]', now() + interval '1 hour'),
  ('e1000000-0000-0000-0000-0000000000b2', 'er-b', 'SRID=4326;LINESTRING(-95.40 29.76, -95.36 29.77, -95.32 29.78)', 800, 100, '[0.3,0.6,0.6,0.6,0.3,0.2,0.5,0.4]', now() + interval '1 hour'),
  ('e1000000-0000-0000-0000-0000000000a1', 'er-a', 'SRID=4326;LINESTRING(-95.40 29.76, -95.36 29.77, -95.32 29.78)', 800, 100, '[0.3,0.6,0.6,0.6,0.3,0.2,0.5,0.4]', now() + interval '1 hour'),
  ('e1000000-0000-0000-0000-0000000000a2', 'er-a', 'SRID=4326;LINESTRING(-95.40 29.76, -95.36 29.77, -95.32 29.78)', 800, 100, '[0.3,0.6,0.6,0.6,0.3,0.2,0.5,0.4]', now() + interval '2 hours');
insert into public.cargo_compartments (leg_id, label, kind, capacity_kg, capacity_m3) values ('e1000000-0000-0000-0000-0000000000a2', 'Rear', 'ambient', 50, 1);
insert into public.delivery_requests (id, owner_id, pickup, dropoff, payload_kg, handling_note, cargo_profile) values
  ('e2000000-0000-0000-0000-000000000001', 'er-a', 'SRID=4326;POINT(-95.390 29.7625)', 'SRID=4326;POINT(-95.350 29.7725)', 10, 'SYNTHETIC delivered note', '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]'),
  ('e2000000-0000-0000-0000-000000000002', 'er-a', 'SRID=4326;POINT(-95.390 29.7625)', 'SRID=4326;POINT(-95.350 29.7725)', 10, 'SYNTHETIC pending note', '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]'),
  ('e2000000-0000-0000-0000-000000000003', 'er-b', 'SRID=4326;POINT(-95.390 29.7625)', 'SRID=4326;POINT(-95.350 29.7725)', 10, 'SYNTHETIC b secret note', '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]'),
  ('e2000000-0000-0000-0000-000000000004', 'er-a', 'SRID=4326;POINT(-95.390 29.7625)', 'SRID=4326;POINT(-95.350 29.7725)', 10, 'SYNTHETIC active note', '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]');
insert into public.cooperatives (id, owner_id, name) values
  ('e3000000-0000-0000-0000-000000000001', 'er-a', 'SYNTHETIC shared co-op'), ('e3000000-0000-0000-0000-000000000002', 'er-a', 'SYNTHETIC solo co-op');
insert into public.cooperative_members (cooperative_id, user_id) values
  ('e3000000-0000-0000-0000-000000000001', 'er-a'), ('e3000000-0000-0000-0000-000000000001', 'er-b'), ('e3000000-0000-0000-0000-000000000002', 'er-a');

-- Loop 1: delivered (er-a sends, er-b drives). Loop 3: proposed (er-b sends, er-a drives). Loop 4: confirmed (er-a sends, er-b drives).
select t.as_user('er-a');
select public.propose_loop('e2000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-0000000000b1');
select public.accept_loop('e2000000-0000-0000-0000-000000000001');
select t.as_user('er-b');
select public.accept_loop('e2000000-0000-0000-0000-000000000001');
select public.record_handoff('e2000000-0000-0000-0000-000000000001', 'pickup', 'handoffs/e2000000-0000-0000-0000-000000000001/pickup-a.png');
select public.record_handoff('e2000000-0000-0000-0000-000000000001', 'delivery', 'handoffs/e2000000-0000-0000-0000-000000000001/delivery-a.png');
select public.propose_loop('e2000000-0000-0000-0000-000000000003', 'e1000000-0000-0000-0000-0000000000a1');
select t.as_user('er-a');
select public.propose_loop('e2000000-0000-0000-0000-000000000004', 'e1000000-0000-0000-0000-0000000000b2');
select public.accept_loop('e2000000-0000-0000-0000-000000000004');
select t.as_user('er-b');
select public.accept_loop('e2000000-0000-0000-0000-000000000004');
reset role;
select t.assert((select handshake_status from public.delivery_requests where id = 'e2000000-0000-0000-0000-000000000001') = 'delivered'
  and (select handshake_status from public.delivery_requests where id = 'e2000000-0000-0000-0000-000000000003') = 'proposed'
  and (select handshake_status from public.delivery_requests where id = 'e2000000-0000-0000-0000-000000000004') = 'accepted_by_both', 'fixture loops are in the intended states');
select count(*) as b_ledger_before from public.savings_ledger where business_id = 'er-b' \gset

-- 1. Export ----------------------------------------------------------------------------------------------------------------------------
select t.as_user('er-a');
select public.export_my_data()::text as a_export \gset
select public.export_my_data() as a_doc \gset
select t.assert((:'a_doc'::jsonb->>'account_id') = 'er-a' and (:'a_doc'::jsonb#>>'{contact,full_name}') = 'SYNTHETIC Alice', 'the export carries the account and its contact details');
select t.assert(jsonb_array_length(:'a_doc'::jsonb->'deliveries_sent') = 3 and jsonb_array_length(:'a_doc'::jsonb->'trips') = 2, 'the export lists own deliveries and trips');
select t.assert(jsonb_array_length(:'a_doc'::jsonb->'deliveries_driven') = 1, 'loops driven for others appear in the export');
select t.assert(:'a_export' not like '%SYNTHETIC b secret note%' and :'a_export' not like '%er-b farm%' and :'a_export' not like '%SYNTHETIC Bob%' and :'a_export' not like '%+15035550102%',
  'the export holds no other party''s notes, names or numbers');
select t.assert(:'a_export' not like '%p256dh%' and :'a_export' not like '%auth_secret%', 'push secrets are never exported');
select t.as_user('er-c');
select public.export_my_data() as c_doc \gset
select t.assert(jsonb_array_length(:'c_doc'::jsonb->'deliveries_sent') = 0 and jsonb_array_length(:'c_doc'::jsonb->'deliveries_driven') = 0
  and (:'c_doc'::jsonb->'contact') = 'null'::jsonb, 'an unrelated account exports nothing of anyone else''s');
select t.as_user(null);
select t.assert(t.raises($$select public.export_my_data()$$, 'permission denied'), 'anonymous callers cannot export');
select t.assert(t.raises($$select public.my_account_id()$$, 'permission denied'), 'anonymous callers cannot read an account id');
select t.as_user('er-c');
select t.assert(public.my_account_id() = 'er-c', 'the account id comes from the verified token');

-- 2. Erasure is server-only -----------------------------------------------------------------------------------------------------------
select t.as_user('er-a');
select t.assert(t.raises($$select public.erase_account_data('er-a')$$, 'permission denied'), 'signed-in clients cannot call the erasure function');
select t.assert(t.raises($$select public.erase_account_data('er-b')$$, 'permission denied'), 'nor erase someone else');
reset role;
set role service_role;
select t.assert(t.raises($$select public.erase_account_data('')$$, 'user_required'), 'a user id is required');

-- 3. A confirmed loop blocks erasure and changes nothing ---------------------------------------------------------------------------
select t.assert(t.raises($$select public.erase_account_data('er-a')$$, 'active_loops'), 'a confirmed loop blocks erasure');
reset role;
select t.assert((select count(*) from public.account_contacts where user_id = 'er-a') = 1 and (select handshake_status from public.delivery_requests where id = 'e2000000-0000-0000-0000-000000000003') = 'proposed', 'a refused erasure leaves everything untouched');
select t.as_user('er-a');
select public.cancel_loop('e2000000-0000-0000-0000-000000000004', 'closing my account');

-- 4. Erasure --------------------------------------------------------------------------------------------------------------------------
reset role;
set role service_role;
select public.erase_account_data('er-a') as result \gset
reset role;
select t.assert((:'result'::jsonb->'photo_keys') @> '["handoffs/e2000000-0000-0000-0000-000000000001/pickup-a.png","handoffs/e2000000-0000-0000-0000-000000000001/delivery-a.png"]'::jsonb, 'the app server is told which photos to delete');
select t.assert((:'result'::jsonb->>'cancelled_loops')::int = 1, 'one proposed loop was cancelled');
select t.assert((select count(*) from public.account_contacts where user_id = 'er-a') = 0
  and (select count(*) from public.notification_channels where user_id = 'er-a') = 0
  and (select count(*) from public.notifications where recipient_id = 'er-a') = 0
  and (select count(*) from public.savings_ledger where business_id = 'er-a') = 0, 'contact, channels, notifications and ledger are gone');
select t.assert((select count(*) from public.delivery_requests where id = 'e2000000-0000-0000-0000-000000000002') = 0, 'an open unmatched request is deleted');
select t.assert((select handshake_status = 'delivered' and handling_note = '[removed]' and handoff_pickup_key is null and handoff_dropoff_key is null
    and extensions.st_x(pickup::geometry) = -95.39 from public.delivery_requests where id = 'e2000000-0000-0000-0000-000000000001'), 'a delivered loop stays but loses its note, photos and exact coordinates');
select t.assert((select handshake_status = 'cancelled' and cancelled_by = 'er-a' from public.delivery_requests where id = 'e2000000-0000-0000-0000-000000000003'), 'a proposed loop is cancelled');
select t.assert((select count(*) from public.notifications where recipient_id = 'er-b' and kind = 'cancelled' and request_id = 'e2000000-0000-0000-0000-000000000003') = 1, 'the other business is told the loop ended');
select t.assert((select count(*) from public.return_legs where id = 'e1000000-0000-0000-0000-0000000000a2') = 0 and (select count(*) from public.cargo_compartments where leg_id = 'e1000000-0000-0000-0000-0000000000a2') = 0, 'an unused trip and its compartments are deleted');
select t.assert((select status = 'closed' from public.return_legs where id = 'e1000000-0000-0000-0000-0000000000a1'), 'a trip another loop still references is kept, closed');
select t.assert((select business_name = 'Closed account' from public.producer_profiles where user_id = 'er-a'), 'the profile becomes a tombstone');
select t.assert((select owner_id = 'er-b' from public.cooperatives where id = 'e3000000-0000-0000-0000-000000000001')
  and (select count(*) from public.cooperative_members where user_id = 'er-a') = 0
  and (select count(*) from public.cooperatives where id = 'e3000000-0000-0000-0000-000000000002') = 0, 'a shared co-op passes to its next member; a solo one is dissolved');
select t.assert((select count(*) from public.account_contacts where user_id = 'er-b') = 1 and (select count(*) from public.savings_ledger where business_id = 'er-b') = :b_ledger_before
  and (select count(*) from public.return_legs where owner_id = 'er-b') = 2, 'the other business keeps all of its own data');

-- 5. Running it again is harmless ---------------------------------------------------------------------------------------------------------
set role service_role;
select t.assert((public.erase_account_data('er-a')->'photo_keys') = '[]'::jsonb, 'a second erasure finds nothing left');
reset role;
rollback;
select 'ALL ERASURE SQL TESTS PASSED';
