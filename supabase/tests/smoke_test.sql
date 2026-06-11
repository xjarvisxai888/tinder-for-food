-- Smoke tests for the Munch Match schema: RPC behavior, sponsored billing
-- integrity, freemium gating, group-match trigger, RLS visibility.
-- Run via run_local.sh against a scratch database. Every block raises on
-- failure (psql -v ON_ERROR_STOP=1 aborts the run), so a clean exit = pass.

\set ON_ERROR_STOP 1

-- ---------- fixtures ----------

insert into auth.users (id, is_anonymous) values
  ('00000000-0000-4000-8000-00000000000a', true),   -- guest Alice
  ('00000000-0000-4000-8000-00000000000b', true),   -- guest Bob
  ('00000000-0000-4000-8000-00000000000c', false);  -- owner Carol

do $$
begin
  if (select count(*) from public.profiles) <> 3 then
    raise exception 'TEST handle_new_user: expected 3 profiles, got %',
      (select count(*) from public.profiles);
  end if;
end $$;

insert into public.restaurants (id, name, latitude, longitude, city) values
  ('yelp-r1', 'Taco Verde', 30.2672, -97.7431, 'Austin'),
  ('yelp-r2', 'Ramen Koji', 30.2700, -97.7400, 'Austin');

-- ---------- solo swipe + sponsored billing integrity ----------

-- Carol claims r1 (RLS: must run as authenticated; plan pinned to 'none').
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000c', false);
insert into public.restaurant_accounts (owner_id, restaurant_id)
values ('00000000-0000-4000-8000-00000000000c', 'yelp-r1');

-- Self-granting a paid plan at claim time must be rejected by RLS.
do $$
begin
  begin
    insert into public.restaurant_accounts (owner_id, restaurant_id, plan)
    values ('00000000-0000-4000-8000-00000000000c', 'yelp-r2', 'pro');
    raise exception 'TEST plan escalation: insert with plan=pro should have been blocked';
  exception when insufficient_privilege or check_violation then
    null; -- expected: RLS with_check rejects it
  end;
end $$;
reset role;

-- Simulate the Stripe webhook upgrading Carol (service role bypasses RLS).
update public.restaurant_accounts set plan = 'pro'
where owner_id = '00000000-0000-4000-8000-00000000000c';

-- Carol launches a campaign on r1: $1.00 budget, 25¢ per right-swipe.
set role authenticated;
insert into public.sponsored_campaigns (account_id, restaurant_id, budget_cents, cost_per_right_swipe_cents)
select id, 'yelp-r1', 100, 25 from public.restaurant_accounts
where owner_id = '00000000-0000-4000-8000-00000000000c';

-- Owners must not be able to touch spent_cents (column grant).
do $$
begin
  begin
    update public.sponsored_campaigns set spent_cents = 0;
    raise exception 'TEST spent_cents: owner update should have been blocked';
  exception when insufficient_privilege then
    null; -- expected
  end;
end $$;
reset role;

-- Alice gets a served impression (normally written by yelp-deck/service role).
insert into public.sponsored_events (campaign_id, user_id, kind)
select id, '00000000-0000-4000-8000-00000000000a', 'impression'
from public.sponsored_campaigns limit 1;

-- Stash the campaign id while we can still see it: RLS (correctly) hides
-- other owners' campaigns from the swiping users below.
select set_config('test.campaign_id', id::text, false)
from public.sponsored_campaigns limit 1;

-- Alice right-swipes the sponsored card: exactly one 25¢ charge.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000a', false);

do $$
declare
  v_campaign uuid;
  v_result jsonb;
  v_spent integer;
begin
  v_campaign := current_setting('test.campaign_id')::uuid;

  v_result := public.record_swipe('yelp-r1', 'right',
    '11111111-1111-4111-8111-111111111111'::uuid, null, v_campaign, 30.26, -97.74);
  if (v_result->>'charged')::boolean is not true then
    raise exception 'TEST billing: first sponsored right-swipe should charge';
  end if;

  -- Same user, new session: dedup must refund, never double-charge.
  v_result := public.record_swipe('yelp-r1', 'right',
    '22222222-2222-4222-8222-222222222222'::uuid, null, v_campaign, 30.26, -97.74);
  if (v_result->>'charged')::boolean is true then
    raise exception 'TEST billing: same user charged twice for one campaign';
  end if;

  -- Campaign/restaurant mismatch must never charge (budget-drain guard).
  v_result := public.record_swipe('yelp-r2', 'right',
    '33333333-3333-4333-8333-333333333333'::uuid, null, v_campaign, 30.26, -97.74);
  if (v_result->>'charged')::boolean is true then
    raise exception 'TEST billing: charged a campaign for the wrong restaurant';
  end if;


end $$;

-- Bob has no served impression: right-swipe must not charge.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000b', false);
do $$
declare
  v_campaign uuid;
  v_result jsonb;
begin
  v_campaign := current_setting('test.campaign_id')::uuid;
  v_result := public.record_swipe('yelp-r1', 'right',
    '44444444-4444-4444-8444-444444444444'::uuid, null, v_campaign, 30.26, -97.74);
  if (v_result->>'charged')::boolean is true then
    raise exception 'TEST billing: charged without a served impression';
  end if;
end $$;

-- ---------- freemium gate (jsonb config cast) + group flow ----------

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000a', false);

do $$
declare
  v_lobby public.group_lobbies;
  v_joined public.group_lobbies;
  v_matches integer;
  v_status text;
  i integer;
begin
  -- 3 free lobbies/week pass; the 4th must hit the gate.
  for i in 1..3 loop
    v_lobby := public.create_lobby(30.2672, -97.7431, 5000);
  end loop;
  begin
    perform public.create_lobby(30.2672, -97.7431, 5000);
    raise exception 'TEST freemium: 4th lobby should have raised LOBBY_LIMIT_REACHED';
  exception when others then
    if sqlerrm not like '%LOBBY_LIMIT_REACHED%' then raise; end if;
  end;

  -- Swiping before the host starts must be rejected.
  begin
    perform public.record_group_swipe(v_lobby.id, 'yelp-r1', 'right');
    raise exception 'TEST lobby state: swipe in open lobby should be rejected';
  exception when others then
    if sqlerrm not like '%LOBBY_NOT_SWIPING%' then raise; end if;
  end;

  -- Bob joins by code; host starts; both right-swipe r1 => unanimous match.
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000b', false);
  v_joined := public.join_lobby(v_lobby.code);
  if v_joined.id <> v_lobby.id then
    raise exception 'TEST join_lobby: joined wrong lobby';
  end if;

  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000a', false);
  perform public.start_lobby(v_lobby.id);
  perform public.record_group_swipe(v_lobby.id, 'yelp-r1', 'right');
  perform public.record_group_swipe(v_lobby.id, 'yelp-r2', 'left');

  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000b', false);
  perform public.record_group_swipe(v_lobby.id, 'yelp-r2', 'right'); -- not unanimous
  perform public.record_group_swipe(v_lobby.id, 'yelp-r1', 'right'); -- unanimous!

  select count(*) into v_matches from public.group_matches where lobby_id = v_lobby.id;
  if v_matches <> 1 then
    raise exception 'TEST group match: expected exactly 1 match, got %', v_matches;
  end if;
  select status into v_status from public.group_lobbies where id = v_lobby.id;
  if v_status <> 'matched' then
    raise exception 'TEST group match: lobby status should be matched, got %', v_status;
  end if;

  -- RLS visibility (this used to infinitely recurse): Bob reads lobby tables.
  if (select count(*) from public.group_members where lobby_id = v_lobby.id) <> 2 then
    raise exception 'TEST RLS: member should see both lobby members';
  end if;
  if not exists (select 1 from public.group_lobbies where id = v_lobby.id) then
    raise exception 'TEST RLS: member should see the lobby row';
  end if;
  if not exists (select 1 from public.group_matches where lobby_id = v_lobby.id) then
    raise exception 'TEST RLS: member should see the match';
  end if;
end $$;
reset role;

-- ---------- entitlements: plus bypasses the gate; ordering is monotonic ----------

select public.apply_entitlement('00000000-0000-4000-8000-00000000000b', 'plus',
  now() + interval '30 days', now());
-- A stale, older event must not shrink the entitlement.
select public.apply_entitlement('00000000-0000-4000-8000-00000000000b', 'plus',
  now() + interval '1 day', now() - interval '1 hour');

do $$
declare
  v_expires timestamptz;
  i integer;
begin
  select expires_at into v_expires from public.entitlements
  where user_id = '00000000-0000-4000-8000-00000000000b';
  if v_expires < now() + interval '29 days' then
    raise exception 'TEST entitlements: stale event shrank expires_at to %', v_expires;
  end if;
end $$;

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000b', false);
do $$
declare i integer;
begin
  -- Plus user: more than 3 lobbies must be allowed.
  for i in 1..4 loop
    perform public.create_lobby(30.2672, -97.7431, 5000);
  end loop;
end $$;
reset role;

-- ---------- final spend audit (superuser: RLS hid this from swipers) ----------

do $$
declare
  v_spent integer;
  v_charges integer;
begin
  select spent_cents into v_spent from public.sponsored_campaigns
  where id = current_setting('test.campaign_id')::uuid;
  if v_spent <> 25 then
    raise exception 'TEST spend audit: expected net spent_cents=25, got %', v_spent;
  end if;

  select count(*) into v_charges from public.sponsored_events
  where campaign_id = current_setting('test.campaign_id')::uuid
    and kind = 'right_swipe';
  if v_charges <> 1 then
    raise exception 'TEST spend audit: expected exactly 1 billed event, got %', v_charges;
  end if;
end $$;

select 'ALL SMOKE TESTS PASSED' as result;
