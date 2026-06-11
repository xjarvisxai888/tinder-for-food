// Affiliate click tracker.
//
//   POST /affiliate-redirect            (Authorization: Bearer <user JWT>)
//     body { provider, rid } -> logs the click attributed to the verified
//     caller and returns { url } for the client to open. The user identity
//     comes from the JWT — never from a spoofable parameter.
//
//   GET  /affiliate-redirect?provider=&rid=   (unauthenticated, e.g. QR/email)
//     -> logs an anonymous click and 302s to the destination.
//
//   GET  /affiliate-redirect/postback?click_id=&payout=
//     (x-postback-token header) -> conversion postback for network pixels.
//
// Affiliate templates come from env (per-network deep link wrappers), e.g.
//   AFFILIATE_TEMPLATE_DOORDASH="https://doordash.sjv.io/c/123/456/789?u={url}"
// If a template is missing we still link to the direct destination so the
// demo works before affiliate accounts are approved.

import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json, preflight } from "../_shared/http.ts";

const PROVIDERS = ["doordash", "ubereats", "grubhub", "opentable", "resy"] as const;
type Provider = (typeof PROVIDERS)[number];

function directUrl(provider: Provider, r: {
  name: string;
  latitude: number;
  longitude: number;
  city: string | null;
}): string {
  const q = encodeURIComponent(r.name);
  switch (provider) {
    case "doordash":
      return `https://www.doordash.com/search/store/${q}/`;
    case "ubereats": {
      const pl = btoa(
        JSON.stringify({
          address: r.city ?? "",
          latitude: r.latitude,
          longitude: r.longitude,
        }),
      );
      return `https://www.ubereats.com/search?q=${q}&pl=${encodeURIComponent(pl)}`;
    }
    case "grubhub":
      return `https://www.grubhub.com/search?queryText=${q}`;
    case "opentable":
      return `https://www.opentable.com/s?term=${q}&latitude=${r.latitude}&longitude=${r.longitude}&covers=2`;
    case "resy":
      return `https://resy.com/cities/${encodeURIComponent(
        (r.city ?? "").toLowerCase().replace(/\s+/g, "-"),
      )}?query=${q}`;
  }
}

function wrapAffiliate(provider: Provider, dest: string): string {
  const template = Deno.env.get(`AFFILIATE_TEMPLATE_${provider.toUpperCase()}`);
  if (!template) return dest;
  return template.replace("{url}", encodeURIComponent(dest));
}

// Constant-time secret comparison via digest equality.
async function safeEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [da, db] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(a)),
    crypto.subtle.digest("SHA-256", enc.encode(b)),
  ]);
  const va = new Uint8Array(da);
  const vb = new Uint8Array(db);
  let diff = 0;
  for (let i = 0; i < va.length; i++) diff |= va[i] ^ vb[i];
  return diff === 0;
}

async function buildTrackedUrl(
  admin: SupabaseClient,
  provider: Provider,
  rid: string,
  uid: string | null,
): Promise<{ url: string } | { error: string; status: number }> {
  const { data: r } = await admin
    .from("restaurants")
    .select("name, latitude, longitude, city")
    .eq("id", rid)
    .maybeSingle();
  if (!r) return { error: "restaurant not found", status: 404 };

  const dest = wrapAffiliate(provider, directUrl(provider, r));

  // Click-spam guard: reuse a click logged in the last 10 minutes instead of
  // inserting a duplicate (protects affiliate-fraud flags & click counts).
  let clickId: string | null = null;
  if (uid) {
    const { data: recent } = await admin
      .from("affiliate_clicks")
      .select("id")
      .eq("user_id", uid)
      .eq("restaurant_id", rid)
      .eq("provider", provider)
      .gte("created_at", new Date(Date.now() - 10 * 60 * 1000).toISOString())
      .limit(1);
    clickId = recent?.[0]?.id ?? null;
  }

  if (!clickId) {
    const { data: inserted, error } = await admin
      .from("affiliate_clicks")
      .insert({ user_id: uid, restaurant_id: rid, provider, destination_url: dest })
      .select("id")
      .single();
    if (error) return { error: error.message, status: 500 };
    clickId = inserted.id;
  }

  // Pass click_id through as subId so network postbacks can attribute back.
  return {
    url: dest + (dest.includes("?") ? "&" : "?") + `subId1=${clickId}`,
  };
}

Deno.serve(async (req) => {
  const pf = preflight(req);
  if (pf) return pf;

  const url = new URL(req.url);
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const admin = createClient(supabaseUrl, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  // ---- conversion postback ----
  if (url.pathname.endsWith("/postback")) {
    const token = req.headers.get("x-postback-token") ?? "";
    const expected = Deno.env.get("AFFILIATE_POSTBACK_TOKEN") ?? "";
    if (!expected || !(await safeEqual(token, expected))) {
      return json({ error: "forbidden" }, 403);
    }
    const clickId = url.searchParams.get("click_id");
    if (!clickId) return json({ error: "click_id required" }, 400);

    const payout = Number(url.searchParams.get("payout") ?? 0);
    // Idempotent: only the first postback for a click sets conversion.
    const { data, error } = await admin
      .from("affiliate_clicks")
      .update({
        converted_at: new Date().toISOString(),
        payout_cents: Number.isFinite(payout) ? Math.round(payout) : null,
      })
      .eq("id", clickId)
      .is("converted_at", null)
      .select("id");
    if (error) return json({ error: error.message }, 500);
    return json({ ok: true, updated: (data ?? []).length });
  }

  // ---- authenticated click (mobile app) ----
  if (req.method === "POST") {
    const authHeader = req.headers.get("Authorization") ?? "";
    const userClient = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user },
    } = await userClient.auth.getUser();
    if (!user) return json({ error: "unauthorized" }, 401);

    const body = await req.json().catch(() => null);
    const provider = body?.provider as Provider | undefined;
    const rid = body?.rid as string | undefined;
    if (!provider || !PROVIDERS.includes(provider) || !rid) {
      return json({ error: "provider and rid required" }, 400);
    }

    const result = await buildTrackedUrl(admin, provider, rid, user.id);
    if ("error" in result) return json({ error: result.error }, result.status);
    return json(result);
  }

  // ---- anonymous click + redirect (links outside the app) ----
  const provider = url.searchParams.get("provider") as Provider | null;
  const rid = url.searchParams.get("rid");
  if (!provider || !PROVIDERS.includes(provider) || !rid) {
    return json({ error: "provider and rid required" }, 400);
  }

  const result = await buildTrackedUrl(admin, provider, rid, null);
  if ("error" in result) return json({ error: result.error }, result.status);
  return new Response(null, { status: 302, headers: { Location: result.url } });
});
