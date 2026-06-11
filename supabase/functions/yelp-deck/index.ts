// Deck builder: Yelp search (cached) + already-swiped filtering + sponsored
// card insertion with frequency caps. The Yelp key never reaches the client.

import { createClient } from "jsr:@supabase/supabase-js@2";
import { json, preflight } from "../_shared/http.ts";
import {
  getBusinessPhotos,
  searchRestaurants,
  type ProviderRestaurant,
} from "../_shared/yelp.ts";

const SEARCH_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const PAGE_SIZE = 25;

interface DeckCard extends ProviderRestaurant {
  sponsored: boolean;
  campaign_id: string | null;
  distance_m: number;
}

function cacheKey(
  lat: number,
  lng: number,
  radiusM: number,
  page: number,
  categories: string,
  price: string,
): string {
  // ~110m buckets so nearby users share cache entries (protects Yelp quota).
  // Filters are part of the key — otherwise a filtered search would poison
  // the cache for unfiltered users at the same location.
  return `${lat.toFixed(3)}:${lng.toFixed(3)}:${radiusM}:${page}:${categories}:${price}`;
}

function haversineM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const a =
    Math.sin(toRad(lat2 - lat1) / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(toRad(lng2 - lng1) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(a));
}

Deno.serve(async (req) => {
  const pf = preflight(req);
  if (pf) return pf;

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(supabaseUrl, serviceKey);

    // Authenticate the caller from their JWT.
    const authHeader = req.headers.get("Authorization") ?? "";
    const userClient = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user },
    } = await userClient.auth.getUser();
    if (!user) return json({ error: "unauthorized" }, 401);

    const body = await req.json().catch(() => null);
    if (!body) return json({ error: "invalid JSON body" }, 400);
    const lat = Number(body.latitude);
    const lng = Number(body.longitude);
    const radiusM = Math.min(Number(body.radius_m) || 5000, 40000);
    const page = Math.max(Number(body.page) || 0, 0);
    const categories = typeof body.categories === "string" ? body.categories : "";
    const price = typeof body.price === "string" ? body.price : "";
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return json({ error: "latitude/longitude required" }, 400);
    }

    // ---- 1. search (cache-first) ----
    const key = cacheKey(lat, lng, radiusM, page, categories, price);
    let restaurantIds: string[] = [];
    let total = 0;

    const { data: cached } = await admin
      .from("search_cache")
      .select("restaurant_ids, total, created_at")
      .eq("key", key)
      .maybeSingle();

    const cacheFresh =
      cached && Date.now() - new Date(cached.created_at).getTime() < SEARCH_CACHE_TTL_MS;

    if (cacheFresh) {
      restaurantIds = cached.restaurant_ids;
      total = cached.total;
    } else {
      const result = await searchRestaurants({
        latitude: lat,
        longitude: lng,
        radiusM,
        offset: page * PAGE_SIZE,
        limit: PAGE_SIZE,
        categories: categories || undefined,
        price: price || undefined,
      });
      total = result.total;

      // Enrich with multi-photo sets, bounded concurrency of 5 to respect QPS.
      const enriched: ProviderRestaurant[] = [];
      for (let i = 0; i < result.restaurants.length; i += 5) {
        const batch = result.restaurants.slice(i, i + 5);
        const photoSets = await Promise.all(batch.map((r) => getBusinessPhotos(r.id)));
        batch.forEach((r, idx) => {
          enriched.push({ ...r, photos: photoSets[idx].length ? photoSets[idx] : r.photos });
        });
      }

      if (enriched.length > 0) {
        const { error: upsertErr } = await admin.from("restaurants").upsert(
          enriched.map((r) => ({ ...r, fetched_at: new Date().toISOString() })),
          { onConflict: "id" },
        );
        if (upsertErr) throw upsertErr;
      }

      restaurantIds = enriched.map((r) => r.id);
      await admin
        .from("search_cache")
        .upsert({ key, restaurant_ids: restaurantIds, total, created_at: new Date().toISOString() });
    }

    if (restaurantIds.length === 0) {
      return json({ cards: [], total, page, exhausted: true });
    }

    // ---- 2. load card data & filter recently-swiped ----
    const { data: configRows } = await admin
      .from("app_config")
      .select("key, value")
      .in("key", ["sponsored_slot_interval", "deck_dedupe_days", "sponsored_enabled"]);
    const config = Object.fromEntries((configRows ?? []).map((r) => [r.key, r.value]));
    const dedupeDays = Number(config["deck_dedupe_days"] ?? 14);
    const slotInterval = Math.max(Number(config["sponsored_slot_interval"] ?? 5), 2);
    const sponsoredEnabled = config["sponsored_enabled"] !== false; // kill-switch

    const { data: rows, error: restErr } = await admin
      .from("restaurants")
      .select("*")
      .in("id", restaurantIds);
    if (restErr) throw restErr;

    const since = new Date(Date.now() - dedupeDays * 86400000).toISOString();
    const { data: seen } = await admin
      .from("swipes")
      .select("restaurant_id")
      .eq("user_id", user.id)
      .gte("created_at", since)
      .in("restaurant_id", restaurantIds);
    const seenIds = new Set((seen ?? []).map((s) => s.restaurant_id));

    const byId = new Map((rows ?? []).map((r) => [r.id, r]));
    const organic: DeckCard[] = restaurantIds
      .filter((id) => byId.has(id) && !seenIds.has(id))
      .map((id) => {
        const r = byId.get(id)!;
        return {
          ...r,
          sponsored: false,
          campaign_id: null,
          distance_m: Math.round(haversineM(lat, lng, r.latitude, r.longitude)),
        } as DeckCard;
      });

    // ---- 3. sponsored insertion (gated by the sponsored_enabled switch) ----
    const nowIso = new Date().toISOString();
    const { data: campaigns } = sponsoredEnabled
      ? await admin
          .from("sponsored_campaigns")
          .select("*, restaurants(*)")
          .eq("status", "active")
          .lte("starts_at", nowIso)
          .gte("ends_at", nowIso)
      : { data: [] as never[] };

    const sponsoredCards: DeckCard[] = [];
    for (const c of campaigns ?? []) {
      const r = c.restaurants;
      if (!r) continue;
      const dist = haversineM(lat, lng, r.latitude, r.longitude);
      if (dist > c.radius_m) continue;
      if (c.spent_cents + c.cost_per_right_swipe_cents > c.budget_cents) continue;
      if (organic.some((o) => o.id === r.id)) continue; // already in deck organically
      if (seenIds.has(r.id)) continue;

      // Daily frequency cap per user.
      const dayStart = new Date();
      dayStart.setUTCHours(0, 0, 0, 0);
      const { count } = await admin
        .from("sponsored_events")
        .select("id", { count: "exact", head: true })
        .eq("campaign_id", c.id)
        .eq("user_id", user.id)
        .eq("kind", "impression")
        .gte("created_at", dayStart.toISOString());
      if ((count ?? 0) >= c.daily_user_frequency_cap) continue;

      sponsoredCards.push({
        ...r,
        sponsored: true,
        campaign_id: c.id,
        distance_m: Math.round(dist),
      } as DeckCard);
    }

    // Interleave: a sponsored card every `slotInterval` positions.
    const deck: DeckCard[] = [];
    let sIdx = 0;
    organic.forEach((card, i) => {
      if (sIdx < sponsoredCards.length && i > 0 && i % slotInterval === 0) {
        deck.push(sponsoredCards[sIdx++]);
      }
      deck.push(card);
    });
    // Short/empty organic page: still serve one eligible sponsored card
    // rather than dropping paid placements on the floor.
    if (sIdx === 0 && sponsoredCards.length > 0 && organic.length < slotInterval) {
      deck.push(sponsoredCards[sIdx++]);
    }

    // Log impressions for inserted sponsored cards (fire-and-record).
    if (sIdx > 0) {
      await admin.from("sponsored_events").insert(
        sponsoredCards.slice(0, sIdx).map((c) => ({
          campaign_id: c.campaign_id,
          user_id: user.id,
          kind: "impression",
          billed_cents: 0,
        })),
      );
    }

    return json({
      cards: deck,
      total,
      page,
      exhausted: (page + 1) * PAGE_SIZE >= total && organic.length === 0,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "unknown error";
    const status = msg === "YELP_RATE_LIMITED" ? 429 : 500;
    return json({ error: msg }, status);
  }
});
