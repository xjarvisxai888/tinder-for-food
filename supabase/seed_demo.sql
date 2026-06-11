-- Demo seed: populates the B2B dashboard with 30 days of believable swipe
-- data so Overview / Photo performance charts are alive in a pitch.
--
-- Safe to run on a fresh demo Supabase project (SQL editor or psql).
-- Demo pitch flow afterwards:
--   1. Sign up in the dashboard, claim "Taco Verde (Demo)".
--   2. (To demo campaigns) upgrade the account in the SQL editor:
--        update public.restaurant_accounts set plan = 'pro';
--   3. Overview + Photo performance are already populated by this seed.
--
-- Idempotent-ish: demo rows use the 'demo-' id prefix; re-running first
-- clears previous demo data.

begin;

select setseed(0.42); -- reproducible "randomness"

-- ---------- clear previous demo data ----------
delete from public.swipes where restaurant_id like 'demo-%';
delete from public.favorites where restaurant_id like 'demo-%';
delete from public.restaurants where id like 'demo-%';
delete from auth.users where email like 'demo-diner-%@munchmatch.demo';

-- ---------- restaurants ----------
insert into public.restaurants
  (id, name, photos, image_url, categories, price, rating, review_count,
   latitude, longitude, address, city) values
  ('demo-taco-verde', 'Taco Verde (Demo)',
   '["https://picsum.photos/seed/taco1/600/400","https://picsum.photos/seed/taco2/600/400","https://picsum.photos/seed/taco3/600/400"]'::jsonb,
   'https://picsum.photos/seed/taco1/600/400',
   '[{"alias":"mexican","title":"Mexican"},{"alias":"tacos","title":"Tacos"}]'::jsonb,
   '$', 4.5, 412, 30.2672, -97.7431, '1204 S Lamar Blvd', 'Austin'),
  ('demo-ramen-koji', 'Ramen Koji (Demo)',
   '["https://picsum.photos/seed/ramen1/600/400","https://picsum.photos/seed/ramen2/600/400","https://picsum.photos/seed/ramen3/600/400"]'::jsonb,
   'https://picsum.photos/seed/ramen1/600/400',
   '[{"alias":"ramen","title":"Ramen"},{"alias":"japanese","title":"Japanese"}]'::jsonb,
   '$$', 4.7, 689, 30.2710, -97.7405, '610 E 6th St', 'Austin'),
  ('demo-brick-oven', 'Brick & Basil (Demo)',
   '["https://picsum.photos/seed/pizza1/600/400","https://picsum.photos/seed/pizza2/600/400","https://picsum.photos/seed/pizza3/600/400"]'::jsonb,
   'https://picsum.photos/seed/pizza1/600/400',
   '[{"alias":"pizza","title":"Pizza"},{"alias":"italian","title":"Italian"}]'::jsonb,
   '$$', 4.3, 287, 30.2655, -97.7388, '900 Congress Ave', 'Austin'),
  ('demo-seoul-bbq', 'Seoul Garden BBQ (Demo)',
   '["https://picsum.photos/seed/bbq1/600/400","https://picsum.photos/seed/bbq2/600/400","https://picsum.photos/seed/bbq3/600/400"]'::jsonb,
   'https://picsum.photos/seed/bbq1/600/400',
   '[{"alias":"korean","title":"Korean"},{"alias":"bbq","title":"Barbeque"}]'::jsonb,
   '$$$', 4.6, 534, 30.2748, -97.7404, '2105 N Lamar Blvd', 'Austin'),
  ('demo-green-bowl', 'The Green Bowl (Demo)',
   '["https://picsum.photos/seed/salad1/600/400","https://picsum.photos/seed/salad2/600/400","https://picsum.photos/seed/salad3/600/400"]'::jsonb,
   'https://picsum.photos/seed/salad1/600/400',
   '[{"alias":"salad","title":"Salad"},{"alias":"healthy","title":"Health Food"}]'::jsonb,
   '$$', 4.1, 156, 30.2630, -97.7460, '500 W 2nd St', 'Austin'),
  ('demo-burger-shack', 'Patty Shack (Demo)',
   '["https://picsum.photos/seed/burger1/600/400","https://picsum.photos/seed/burger2/600/400","https://picsum.photos/seed/burger3/600/400"]'::jsonb,
   'https://picsum.photos/seed/burger1/600/400',
   '[{"alias":"burgers","title":"Burgers"}]'::jsonb,
   '$', 4.4, 821, 30.2695, -97.7510, '1100 Barton Springs Rd', 'Austin'),
  ('demo-pho-house', 'Pho 88 (Demo)',
   '["https://picsum.photos/seed/pho1/600/400","https://picsum.photos/seed/pho2/600/400","https://picsum.photos/seed/pho3/600/400"]'::jsonb,
   'https://picsum.photos/seed/pho1/600/400',
   '[{"alias":"vietnamese","title":"Vietnamese"},{"alias":"noodles","title":"Noodles"}]'::jsonb,
   '$', 4.2, 198, 30.2601, -97.7385, '801 E Cesar Chavez St', 'Austin'),
  ('demo-sushi-mar', 'Sushi del Mar (Demo)',
   '["https://picsum.photos/seed/sushi1/600/400","https://picsum.photos/seed/sushi2/600/400","https://picsum.photos/seed/sushi3/600/400"]'::jsonb,
   'https://picsum.photos/seed/sushi1/600/400',
   '[{"alias":"sushi","title":"Sushi Bars"}]'::jsonb,
   '$$$', 4.8, 945, 30.2682, -97.7420, '300 Colorado St', 'Austin');

-- ---------- demo diners (the on_auth_user_created trigger adds profiles) ----------
insert into auth.users (id, email)
select gen_random_uuid(), 'demo-diner-' || n || '@munchmatch.demo'
from generate_series(1, 40) n;

-- ---------- 30 days of swipes ----------
-- Each restaurant has a base appeal; each photo shifts it (photo 1 strong,
-- photo 3 weak) so the Photo performance page shows a clear winner/loser.
with diners as (
  select u.id, row_number() over (order by u.id) as dn
  from auth.users u where u.email like 'demo-diner-%@munchmatch.demo'
),
appeal as (
  select * from (values
    ('demo-taco-verde',  0.62), ('demo-ramen-koji', 0.71),
    ('demo-brick-oven',  0.48), ('demo-seoul-bbq',  0.66),
    ('demo-green-bowl',  0.33), ('demo-burger-shack', 0.55),
    ('demo-pho-house',   0.44), ('demo-sushi-mar',  0.74)
  ) as t(rid, base_rate)
),
plan as (
  select
    d.id as user_id,
    a.rid,
    a.base_rate,
    day_off,
    -- which of the 3 photos was on screen (uniform)
    (floor(random() * 3) + 1)::int as photo_n,
    random() as roll,
    random() as include_roll
  from diners d
  cross join appeal a
  cross join generate_series(0, 29) as day_off
)
insert into public.swipes
  (user_id, restaurant_id, direction, photo_url, session_id, created_at,
   user_lat, user_lng)
select
  user_id,
  rid,
  case when roll < greatest(0.05, least(0.95,
         base_rate + case photo_n when 1 then 0.12 when 2 then 0.0 else -0.15 end))
       then 'right' else 'left' end,
  (select (r.photos ->> (photo_n - 1)) from public.restaurants r where r.id = rid),
  gen_random_uuid(),
  now() - (day_off || ' days')::interval
    - (floor(random() * 14) || ' hours')::interval,
  30.2672 + (random() - 0.5) * 0.05,
  -97.7431 + (random() - 0.5) * 0.05
from plan
where include_roll < 0.18;  -- each diner sees each restaurant ~5 of 30 days

-- ---------- favorites sprinkle ----------
insert into public.favorites (user_id, restaurant_id)
select distinct user_id, restaurant_id
from public.swipes
where restaurant_id like 'demo-%' and direction = 'right' and random() < 0.15
on conflict do nothing;

commit;

select r.name,
       count(s.id) as swipes,
       count(*) filter (where s.direction = 'right') as rights
from public.restaurants r
join public.swipes s on s.restaurant_id = r.id
where r.id like 'demo-%'
group by r.name order by swipes desc;
