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
