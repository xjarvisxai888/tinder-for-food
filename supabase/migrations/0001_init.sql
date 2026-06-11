-- ============================================================
-- MUNCH MATCH — core schema
-- Sections: profiles/auth, restaurant cache, swipes, favorites,
-- group swipe, monetization (entitlements, campaigns, affiliate),
-- B2B accounts, analytics views, RLS.
-- ============================================================

-- ---------- helpers ----------

-- Haversine distance in meters (avoids the PostGIS dependency for the demo).
create or replace function public.distance_m(
  lat1 double precision, lng1 double precision,
  lat2 double precision, lng2 double precision
) returns double precision
language sql immutable parallel safe as $$
  select 2 * 6371000 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) *
    power(sin(radians(lng2 - lng1) / 2), 2)
  ));
$$;

-- Unambiguous lobby codes: no 0/O/1/I.
create or replace function public.gen_lobby_code() returns text
language sql volatile as $$
  select string_agg(
    substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', (floor(random() * 31) + 1)::int, 1),
    ''
  ) from generate_series(1, 6);
$$;

-- ---------- profiles ----------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text unique,
  avatar_url text,
  is_guest boolean not null default true,
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, is_guest)
  values (new.id, new.is_anonymous)
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- When a guest links Apple/Google, auth.users.is_anonymous flips to false.
create or replace function public.handle_user_updated() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.profiles set is_guest = new.is_anonymous where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_updated
  after update of is_anonymous on auth.users
  for each row execute function public.handle_user_updated();

-- ---------- restaurant cache (Yelp-backed, provider-agnostic) ----------

create table public.restaurants (
  id text primary key,                       -- provider business id (Yelp for demo)
  provider text not null default 'yelp',
  name text not null,
  image_url text,
  photos jsonb not null default '[]'::jsonb, -- string[]
  categories jsonb not null default '[]'::jsonb, -- {alias,title}[]
  price text,                                -- '$'..'$$$$'
  rating numeric,
  review_count integer,
  latitude double precision not null,
  longitude double precision not null,
  address text,
  city text,
  phone text,
  provider_url text,
  is_closed boolean not null default false,
  fetched_at timestamptz not null default now()
);

create index restaurants_geo_idx on public.restaurants (latitude, longitude);

-- Search-page cache: key = geohash-ish rounded coords + radius + page.
create table public.search_cache (
  key text primary key,
  restaurant_ids text[] not null,
  total integer not null default 0,
  created_at timestamptz not null default now()
);

-- ---------- swipes ----------

create table public.swipes (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  restaurant_id text not null references public.restaurants (id) on delete cascade,
  direction text not null check (direction in ('left', 'right')),
  photo_url text,                            -- photo visible at decision time (B2B photo analytics)
  is_sponsored boolean not null default false,
  campaign_id uuid,
  session_id uuid not null,                  -- one deck session
  user_lat double precision,
  user_lng double precision,
  created_at timestamptz not null default now()
);

-- A user can re-encounter a restaurant in a later session, but never twice in one.
create unique index swipes_once_per_session on public.swipes (user_id, restaurant_id, session_id);
create index swipes_restaurant_day_idx on public.swipes (restaurant_id, created_at);
create index swipes_user_recent_idx on public.swipes (user_id, created_at desc);

create table public.favorites (
  user_id uuid not null references public.profiles (id) on delete cascade,
  restaurant_id text not null references public.restaurants (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, restaurant_id)
);

-- ---------- group swipe / party mode ----------

create table public.group_lobbies (
  id uuid primary key default gen_random_uuid(),
  code text not null unique default public.gen_lobby_code(),
  host_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'open' check (status in ('open', 'swiping', 'matched', 'closed')),
  latitude double precision not null,
  longitude double precision not null,
  radius_m integer not null default 5000,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '2 hours'
);

create table public.group_members (
  lobby_id uuid not null references public.group_lobbies (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (lobby_id, user_id)
);

create table public.group_swipes (
  id bigint generated always as identity primary key,
  lobby_id uuid not null references public.group_lobbies (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  restaurant_id text not null references public.restaurants (id) on delete cascade,
  direction text not null check (direction in ('left', 'right')),
  created_at timestamptz not null default now(),
  unique (lobby_id, user_id, restaurant_id)
);

create table public.group_matches (
  lobby_id uuid not null references public.group_lobbies (id) on delete cascade,
  restaurant_id text not null references public.restaurants (id) on delete cascade,
  matched_at timestamptz not null default now(),
  primary key (lobby_id, restaurant_id)
);

-- Membership check that bypasses RLS (security definer). Required because a
-- policy on group_members cannot subquery group_members without infinite
-- recursion, and the lobby/match policies depend on membership too.
-- (Defined here, after group_members exists — SQL bodies are validated at
-- creation time.)
create or replace function public.is_lobby_member(p_lobby uuid, p_user uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.group_members
    where lobby_id = p_lobby and user_id = p_user
  );
$$;

-- Unanimous right-swipe => match. Fires inside the insert transaction so the
-- Realtime event on group_matches reaches every member.
create or replace function public.check_group_match() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  member_count integer;
  right_count integer;
begin
  if new.direction <> 'right' then
    return new;
  end if;

  -- Serialize per lobby: two members right-swiping the same restaurant
  -- concurrently must not both miss the unanimity count (MVCC snapshots
  -- would hide each other's uncommitted insert).
  perform pg_advisory_xact_lock(hashtextextended(new.lobby_id::text, 0));

  select count(*) into member_count
  from public.group_members where lobby_id = new.lobby_id;

  select count(distinct user_id) into right_count
  from public.group_swipes
  where lobby_id = new.lobby_id
    and restaurant_id = new.restaurant_id
    and direction = 'right';

  if member_count >= 2 and right_count >= member_count then
    insert into public.group_matches (lobby_id, restaurant_id)
    values (new.lobby_id, new.restaurant_id)
    on conflict do nothing;

    update public.group_lobbies set status = 'matched'
    where id = new.lobby_id and status = 'swiping';
  end if;

  return new;
end;
$$;

create trigger on_group_swipe
  after insert on public.group_swipes
  for each row execute function public.check_group_match();

-- ---------- monetization: entitlements (RevenueCat-fed) ----------

create table public.entitlements (
  user_id uuid not null references public.profiles (id) on delete cascade,
  entitlement text not null,                 -- 'plus' = unlimited groups + passport + filters
  expires_at timestamptz not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, entitlement)
);

-- Monotonic entitlement writer for the RevenueCat webhook: an event only
-- applies if it is newer than the last applied event (updated_at stores the
-- event timestamp), so delayed/redelivered events can't shrink or revoke a
-- newer entitlement.
create or replace function public.apply_entitlement(
  p_user uuid,
  p_entitlement text,
  p_expires_at timestamptz,
  p_event_at timestamptz
) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.entitlements (user_id, entitlement, expires_at, updated_at)
  values (p_user, p_entitlement, p_expires_at, p_event_at)
  on conflict (user_id, entitlement) do update
    set expires_at = excluded.expires_at,
        updated_at = excluded.updated_at
    where entitlements.updated_at < excluded.updated_at;
end;
$$;

create or replace function public.has_entitlement(p_user uuid, p_entitlement text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.entitlements
    where user_id = p_user and entitlement = p_entitlement and expires_at > now()
  );
$$;

-- ---------- monetization: B2B accounts & sponsored campaigns ----------

create table public.restaurant_accounts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  restaurant_id text not null references public.restaurants (id),
  stripe_customer_id text,
  plan text not null default 'none' check (plan in ('none', 'basic', 'pro')),
  created_at timestamptz not null default now(),
  unique (owner_id, restaurant_id)
);

create table public.sponsored_campaigns (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.restaurant_accounts (id) on delete cascade,
  restaurant_id text not null references public.restaurants (id),
  status text not null default 'active' check (status in ('active', 'paused', 'exhausted', 'ended')),
  budget_cents integer not null check (budget_cents > 0),
  spent_cents integer not null default 0,
  cost_per_right_swipe_cents integer not null default 25 check (cost_per_right_swipe_cents > 0),
  radius_m integer not null default 8000,
  daily_user_frequency_cap integer not null default 2,
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null default now() + interval '30 days',
  created_at timestamptz not null default now()
);

create index campaigns_active_idx on public.sponsored_campaigns (status, starts_at, ends_at);

-- Impressions + billable right swipes. The unique partial index is the
-- anti-double-billing guarantee: one charge per (campaign, user), ever.
create table public.sponsored_events (
  id bigint generated always as identity primary key,
  campaign_id uuid not null references public.sponsored_campaigns (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('impression', 'right_swipe')),
  billed_cents integer not null default 0,
  created_at timestamptz not null default now()
);

create unique index sponsored_one_charge_per_user
  on public.sponsored_events (campaign_id, user_id) where (kind = 'right_swipe');
create index sponsored_events_freqcap_idx
  on public.sponsored_events (campaign_id, user_id, created_at) where (kind = 'impression');

-- ---------- monetization: affiliate clicks ----------

create table public.affiliate_clicks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles (id) on delete set null,
  restaurant_id text references public.restaurants (id) on delete set null,
  provider text not null check (provider in ('doordash', 'ubereats', 'grubhub', 'opentable', 'resy')),
  destination_url text not null,
  converted_at timestamptz,
  payout_cents integer,
  created_at timestamptz not null default now()
);

-- Click-spam guard: collapse repeat clicks within 10 minutes.
create index affiliate_clicks_dedup_idx
  on public.affiliate_clicks (user_id, restaurant_id, provider, created_at);

-- ---------- remote config (ads kill-switch etc.) ----------

create table public.app_config (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

insert into public.app_config (key, value) values
  ('ads_enabled', 'false'::jsonb),          -- AdMob display ads kill-switch
  ('sponsored_enabled', 'true'::jsonb),     -- sponsored-card insertion kill-switch
  ('sponsored_slot_interval', '5'::jsonb),
  ('free_lobbies_per_week', '3'::jsonb),
  ('deck_dedupe_days', '14'::jsonb);

-- ============================================================
-- RPCs (the only write path for swipes & lobbies — RLS blocks
-- direct inserts so billing and gating cannot be bypassed)
-- ============================================================

-- Record a solo swipe; if it's a billable sponsored right-swipe, charge the
-- campaign atomically. Returns whether the charge happened (for analytics).
create or replace function public.record_swipe(
  p_restaurant_id text,
  p_direction text,
  p_session_id uuid,
  p_photo_url text default null,
  p_campaign_id uuid default null,
  p_lat double precision default null,
  p_lng double precision default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_cost integer;
  v_charged boolean := false;
begin
  if v_user is null then
    raise exception 'not authenticated';
  end if;
  if p_direction not in ('left', 'right') then
    raise exception 'invalid direction';
  end if;

  insert into public.swipes
    (user_id, restaurant_id, direction, photo_url, is_sponsored, campaign_id, session_id, user_lat, user_lng)
  values
    (v_user, p_restaurant_id, p_direction, p_photo_url, p_campaign_id is not null, p_campaign_id, p_session_id, p_lat, p_lng)
  on conflict (user_id, restaurant_id, session_id) do nothing;

  if p_campaign_id is not null and p_direction = 'right' then
    -- Atomic budget check + spend: the WHERE clause guarantees we never
    -- overspend even under concurrent right-swipes. The campaign must belong
    -- to the swiped restaurant AND an impression must have been served to
    -- this user — otherwise a malicious client could drain a competitor's
    -- budget by passing an arbitrary campaign id.
    update public.sponsored_campaigns
       set spent_cents = spent_cents + cost_per_right_swipe_cents
     where id = p_campaign_id
       and restaurant_id = p_restaurant_id
       and status = 'active'
       and spent_cents + cost_per_right_swipe_cents <= budget_cents
       and now() between starts_at and ends_at
       and exists (
         select 1 from public.sponsored_events se
         where se.campaign_id = p_campaign_id
           and se.user_id = v_user
           and se.kind = 'impression'
       )
    returning cost_per_right_swipe_cents into v_cost;

    if v_cost is not null then
      begin
        insert into public.sponsored_events (campaign_id, user_id, kind, billed_cents)
        values (p_campaign_id, v_user, 'right_swipe', v_cost);
        v_charged := true;
      exception when unique_violation then
        -- Same user already billed for this campaign: refund the spend.
        update public.sponsored_campaigns
           set spent_cents = spent_cents - v_cost
         where id = p_campaign_id;
      end;
    end if;

    update public.sponsored_campaigns set status = 'exhausted'
     where id = p_campaign_id and status = 'active'
       and spent_cents + cost_per_right_swipe_cents > budget_cents;
  end if;

  return jsonb_build_object('charged', v_charged);
end;
$$;

-- Freemium gate + lobby creation in one transaction.
create or replace function public.create_lobby(
  p_lat double precision,
  p_lng double precision,
  p_radius_m integer default 5000
) returns public.group_lobbies
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_free_limit integer;
  v_used integer;
  v_lobby public.group_lobbies;
  v_attempt integer;
begin
  if v_user is null then raise exception 'not authenticated'; end if;

  if not public.has_entitlement(v_user, 'plus') then
    -- jsonb has no direct ::integer cast; extract the scalar as text first.
    select (value #>> '{}')::integer into v_free_limit
    from public.app_config where key = 'free_lobbies_per_week';

    select count(*) into v_used
    from public.group_lobbies
    where host_id = v_user and created_at > now() - interval '7 days';

    if v_used >= coalesce(v_free_limit, 3) then
      raise exception 'LOBBY_LIMIT_REACHED' using errcode = 'P0001';
    end if;
  end if;

  -- Lobby codes are random 6-char strings; retry on the rare collision.
  for v_attempt in 1..5 loop
    begin
      insert into public.group_lobbies (host_id, latitude, longitude, radius_m)
      values (v_user, p_lat, p_lng, least(p_radius_m, 40000))
      returning * into v_lobby;
      exit;
    exception when unique_violation then
      if v_attempt = 5 then raise; end if;
    end;
  end loop;

  insert into public.group_members (lobby_id, user_id) values (v_lobby.id, v_user);
  return v_lobby;
end;
$$;

create or replace function public.join_lobby(p_code text) returns public.group_lobbies
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_lobby public.group_lobbies;
begin
  if v_user is null then raise exception 'not authenticated'; end if;

  select * into v_lobby from public.group_lobbies
  where code = upper(trim(p_code)) and status = 'open' and expires_at > now();

  if v_lobby.id is null then
    raise exception 'LOBBY_NOT_FOUND' using errcode = 'P0001';
  end if;

  insert into public.group_members (lobby_id, user_id)
  values (v_lobby.id, v_user)
  on conflict do nothing;

  return v_lobby;
end;
$$;

create or replace function public.start_lobby(p_lobby_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.group_lobbies set status = 'swiping'
  where id = p_lobby_id and host_id = auth.uid() and status = 'open';
  if not found then
    raise exception 'NOT_HOST_OR_NOT_OPEN' using errcode = 'P0001';
  end if;
end;
$$;

create or replace function public.record_group_swipe(
  p_lobby_id uuid,
  p_restaurant_id text,
  p_direction text
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'not authenticated'; end if;
  if p_direction not in ('left', 'right') then raise exception 'invalid direction'; end if;
  if not exists (
    select 1 from public.group_members where lobby_id = p_lobby_id and user_id = v_user
  ) then
    raise exception 'NOT_A_MEMBER' using errcode = 'P0001';
  end if;

  -- Swiping is only valid while the lobby is live and in its swiping phase.
  if not exists (
    select 1 from public.group_lobbies
    where id = p_lobby_id and status = 'swiping' and expires_at > now()
  ) then
    raise exception 'LOBBY_NOT_SWIPING' using errcode = 'P0001';
  end if;

  insert into public.group_swipes (lobby_id, user_id, restaurant_id, direction)
  values (p_lobby_id, v_user, p_restaurant_id, p_direction)
  on conflict (lobby_id, user_id, restaurant_id) do nothing;
end;
$$;

-- ============================================================
-- B2B analytics views (security_invoker: RLS of underlying
-- tables applies, so owners only see their own restaurants)
-- ============================================================

create view public.restaurant_daily_stats
with (security_invoker = true) as
select
  restaurant_id,
  date_trunc('day', created_at)::date as day,
  count(*) as total_swipes,
  count(*) filter (where direction = 'right') as right_swipes,
  round(
    count(*) filter (where direction = 'right')::numeric / nullif(count(*), 0), 3
  ) as right_rate
from public.swipes
group by restaurant_id, date_trunc('day', created_at)::date;

create view public.restaurant_photo_stats
with (security_invoker = true) as
select
  restaurant_id,
  photo_url,
  count(*) as impressions,
  count(*) filter (where direction = 'right') as right_swipes,
  round(
    count(*) filter (where direction = 'right')::numeric / nullif(count(*), 0), 3
  ) as right_rate
from public.swipes
where photo_url is not null
group by restaurant_id, photo_url;

-- ============================================================
-- Row Level Security
-- ============================================================

alter table public.profiles enable row level security;
alter table public.restaurants enable row level security;
alter table public.search_cache enable row level security;
alter table public.swipes enable row level security;
alter table public.favorites enable row level security;
alter table public.group_lobbies enable row level security;
alter table public.group_members enable row level security;
alter table public.group_swipes enable row level security;
alter table public.group_matches enable row level security;
alter table public.entitlements enable row level security;
alter table public.restaurant_accounts enable row level security;
alter table public.sponsored_campaigns enable row level security;
alter table public.sponsored_events enable row level security;
alter table public.affiliate_clicks enable row level security;
alter table public.app_config enable row level security;

-- profiles: readable (usernames in lobbies), self-editable
create policy profiles_select on public.profiles for select to authenticated using (true);
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- restaurants: read-only to clients; written by edge functions (service role)
create policy restaurants_select on public.restaurants for select to authenticated using (true);

-- search_cache: service-role only (no policies => denied to clients)

-- swipes: read own; restaurant owners read swipes for their restaurant.
-- Inserts ONLY via record_swipe (security definer) — no insert policy.
create policy swipes_select_own on public.swipes for select to authenticated
  using (user_id = auth.uid());
create policy swipes_select_owner on public.swipes for select to authenticated
  using (exists (
    select 1 from public.restaurant_accounts ra
    where ra.restaurant_id = swipes.restaurant_id and ra.owner_id = auth.uid()
  ));

-- favorites: full self CRUD
create policy favorites_all on public.favorites for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- lobbies: members read; creation via create_lobby RPC only.
-- All three policies go through is_lobby_member (security definer) — a
-- direct subquery on group_members would recurse infinitely under RLS.
create policy lobbies_select on public.group_lobbies for select to authenticated
  using (public.is_lobby_member(group_lobbies.id, auth.uid()));

create policy members_select on public.group_members for select to authenticated
  using (public.is_lobby_member(group_members.lobby_id, auth.uid()));

create policy group_swipes_select_own on public.group_swipes for select to authenticated
  using (user_id = auth.uid());

create policy group_matches_select on public.group_matches for select to authenticated
  using (public.is_lobby_member(group_matches.lobby_id, auth.uid()));

-- entitlements: read own; written by revenuecat-webhook (service role)
create policy entitlements_select on public.entitlements for select to authenticated
  using (user_id = auth.uid());

-- B2B: owners manage their own accounts & campaigns
create policy accounts_select on public.restaurant_accounts for select to authenticated
  using (owner_id = auth.uid());
-- plan = 'none' is pinned at insert: only the Stripe webhook (service role,
-- bypasses RLS) may raise a plan. Without this, owners could self-grant
-- 'pro' by inserting their claim row with the plan field set.
create policy accounts_insert on public.restaurant_accounts for insert to authenticated
  with check (owner_id = auth.uid() and plan = 'none');

create policy campaigns_select on public.sponsored_campaigns for select to authenticated
  using (exists (
    select 1 from public.restaurant_accounts ra
    where ra.id = sponsored_campaigns.account_id and ra.owner_id = auth.uid()
  ));
create policy campaigns_insert on public.sponsored_campaigns for insert to authenticated
  with check (exists (
    select 1 from public.restaurant_accounts ra
    where ra.id = account_id and ra.owner_id = auth.uid() and ra.plan in ('basic', 'pro')
  ));
create policy campaigns_update on public.sponsored_campaigns for update to authenticated
  using (exists (
    select 1 from public.restaurant_accounts ra
    where ra.id = sponsored_campaigns.account_id and ra.owner_id = auth.uid()
  ));

-- RLS cannot restrict columns, so without these grants an owner could zero
-- out spent_cents (free sponsored placement) or set it at insert time.
-- Owners may only pause/resume (status); budgets and spend are server-managed
-- after creation.
revoke update on public.sponsored_campaigns from authenticated;
grant update (status) on public.sponsored_campaigns to authenticated;
revoke insert on public.sponsored_campaigns from authenticated;
grant insert (account_id, restaurant_id, budget_cents, cost_per_right_swipe_cents,
              radius_m, daily_user_frequency_cap, starts_at, ends_at)
  on public.sponsored_campaigns to authenticated;

-- sponsored_events: owners read their campaigns' events (spend audit)
create policy sponsored_events_select on public.sponsored_events for select to authenticated
  using (exists (
    select 1 from public.sponsored_campaigns c
    join public.restaurant_accounts ra on ra.id = c.account_id
    where c.id = sponsored_events.campaign_id and ra.owner_id = auth.uid()
  ));

-- affiliate_clicks: service-role only (no policies)

-- app_config: world-readable
create policy app_config_select on public.app_config for select to authenticated using (true);

-- Realtime: lobby tables stream to members
alter publication supabase_realtime add table public.group_matches;
alter publication supabase_realtime add table public.group_members;
alter publication supabase_realtime add table public.group_lobbies;
