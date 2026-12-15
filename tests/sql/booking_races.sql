insert into public.producer_profiles (user_id, business_name, vehicle_type) values
  ('race-sender', 'SYNTHETIC race sender', 'ambient_van'),
  ('race-driver', 'SYNTHETIC race driver', 'ambient_van');

insert into public.return_legs (id, owner_id, route, max_detour_meters, capacity_kg, cargo_profile, depart_at)
select ('10000000-0000-0000-0000-00000000000' || n)::uuid, 'race-driver',
       'SRID=4326;LINESTRING(-122.690 45.505,-122.650 45.508,-122.610 45.512)',
       800, 100, '[0.3,0.6,0.6,0.6,0.3,0.2,0.5,0.4]', now() + interval '1 day'
from generate_series(1,4) n;

insert into public.delivery_requests (id, owner_id, pickup, dropoff, payload_kg, handling_note, cargo_profile)
select ('20000000-0000-0000-0000-00000000000' || n)::uuid, 'race-sender',
       'SRID=4326;POINT(-122.680 45.5055)', 'SRID=4326;POINT(-122.620 45.5112)',
       60, 'SYNTHETIC concurrency test', '[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]'
from generate_series(1,5) n;

insert into public.return_legs(id,owner_id,route,max_detour_meters,capacity_kg,cargo_profile,depart_at,capacity_m3)
select ('10000000-0000-0000-0000-00000000000'||n)::uuid,'race-driver',
  'SRID=4326;LINESTRING(-122.690 45.505,-122.650 45.508,-122.610 45.512)',
  800,100,'[0.3,0.6,0.6,0.6,0.3,0.2,0.5,0.4]',now()+interval '1 day',case when n=5 then 1 end
from generate_series(5,6) n;
insert into public.cargo_compartments(leg_id,label,kind,capacity_kg,capacity_m3)
  values('10000000-0000-0000-0000-000000000005','SYNTHETIC volume bay','ambient',100,0.8);
insert into public.delivery_requests(id,owner_id,pickup,dropoff,payload_kg,handling_note,cargo_profile,volume_m3,delivery_due_at)
select ('20000000-0000-0000-0000-00000000000'||n)::uuid,'race-sender',
  'SRID=4326;POINT(-122.680 45.5055)','SRID=4326;POINT(-122.620 45.5112)',
  10,'SYNTHETIC pooled reliability race','[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]',0.6,
  case when n=8 then now()+interval '1 day 40 minutes' end
from generate_series(6,8) n;
