# Munch Match 🍜🔥

Tinder-style food discovery: swipe right on dinner. Monorepo containing the
consumer mobile app, the B2B restaurant dashboard, and the Supabase backend.

## Architecture

```
apps/
  mobile/      Expo (React Native, TypeScript) — iOS + Android consumer app
  dashboard/   Next.js — restaurant owner analytics, campaigns & billing
supabase/
  migrations/  Postgres schema, RLS, triggers, RPCs, analytics views
  functions/   Edge functions (Deno): yelp-deck, affiliate-redirect,
               revenuecat-webhook
```

| Concern | Choice |
|---|---|
| Restaurant data | Yelp Fusion (demo) behind a provider interface — Google Places swaps in at release (`supabase/functions/_shared/yelp.ts`) |
| Auth | Supabase guest-first anonymous sessions; Apple/Google link onto the guest account |
| Realtime (Group Swipe) | Supabase Realtime (postgres_changes, RLS-scoped) |
| Consumer subscription | RevenueCat ($2.99/mo "Plus": unlimited groups, Passport, filters, no ads) |
| B2B billing | Stripe subscriptions ($29 Basic / $99 Pro) |
| Sponsored Swipes | Pay-per-right-swipe campaigns; atomic budget spend; one charge per user per campaign |
| Ads | AdMob interstitial at end-of-deck only, dark-launched behind `app_config.ads_enabled` |

## Setup

1. **Supabase**: create a project, then
   ```sh
   supabase link --project-ref <ref>
   supabase db push
   cp supabase/.env.example supabase/.env   # fill in
   supabase secrets set --env-file supabase/.env
   supabase functions deploy yelp-deck affiliate-redirect revenuecat-webhook
   ```
   Enable anonymous sign-ins (Auth → Providers → Anonymous), plus Apple & Google providers.
2. **Mobile**: fill `extra` in `apps/mobile/app.json` (Supabase URL/anon key,
   RevenueCat keys), then `npm install && npm run mobile` from the repo root.
   Dev builds: `expo run:ios` / `expo run:android` (AdMob & RevenueCat need
   native builds, not Expo Go).
3. **Dashboard**: `cp apps/dashboard/.env.example apps/dashboard/.env.local`,
   fill it, `npm run dashboard`. Point a Stripe webhook at
   `/api/stripe/webhook` (`checkout.session.completed`,
   `customer.subscription.updated`, `customer.subscription.deleted`).
4. **RevenueCat**: create the `plus` entitlement + monthly $2.99 product, add a
   webhook to the `revenuecat-webhook` function URL with
   `Authorization: Bearer <REVENUECAT_WEBHOOK_TOKEN>`.

## Monetization map (where each revenue stream lives)

- **Affiliate delivery/reservation links** → `affiliate-redirect` edge function
  (click logging, dedup, network wrapping, conversion postbacks) +
  `apps/mobile/src/features/links.ts` + MatchModal placement.
- **Sponsored Swipes** → deck insertion in `yelp-deck`, atomic billing in the
  `record_swipe` RPC, campaign management in `apps/dashboard/app/campaigns`.
- **Plus subscription** → RevenueCat purchase flow (`paywall.tsx`), server-side
  entitlements via webhook, gate enforced in the `create_lobby` RPC.
- **B2B SaaS** → dashboard analytics views + Stripe billing.
- **Ads (dark)** → `apps/mobile/src/lib/ads.ts`, `app_config.ads_enabled`.

## Verification

- `npm run typecheck` — strict TypeScript across mobile + dashboard.
- `npm run test:db` — applies the migration to a scratch local Postgres
  (Supabase env stubbed via `supabase/tests/local_stub.sql`) and runs
  `smoke_test.sql`: sponsored-billing integrity (one charge per user,
  restaurant binding, impression requirement, owner column locks), the
  freemium lobby gate, the full group-swipe flow incl. the unanimity match
  trigger, RLS visibility for lobby members, and entitlement-event ordering.
- `npm run check:functions` — Deno typecheck of the edge functions (uses a
  local import map so blocked networks resolve supabase-js from npm).

All three run in CI on every push (`.github/workflows/ci.yml`).

## Demo data

`supabase/seed_demo.sql` populates 8 demo restaurants, 40 diners, and 30 days
of swipes with deliberate per-photo performance differences. Pitch flow:

1. Run the seed in the Supabase SQL editor (re-runnable; clears old demo rows).
2. Sign up in the dashboard and claim **Taco Verde (Demo)** — Overview and
   Photo performance are immediately populated.
3. To demo campaigns, upgrade the account in the SQL editor:
   `update public.restaurant_accounts set plan = 'pro';`
