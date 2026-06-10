// Affiliate click tracker + redirector.
//   GET /affiliate-redirect?provider=doordash&rid=<yelp_id>&uid=<user_id>
//     -> logs click, 302s to the affiliate-wrapped destination.
//   GET /affiliate-redirect/postback?click_id=<uuid>&payout=<cents>&token=<secret>
//     -> conversion postback target for Impact/CJ network pixels.
//
// Affiliate templates come from env (per-network deep link wrappers), e.g.
//   AFFILIATE_TEMPLATE_DOORDASH="https://doordash.sjv.io/c/123/456/789?u={url}"
// If a template is missing we still redirect to the direct destination so the
// demo works before affiliate accounts are approved.

import { createClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../_shared/http.ts";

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

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  // ---- conversion postback ----
  if (url.pathname.endsWith("/postback")) {
    if (url.searchParams.get("token") !== Deno.env.get("AFFILIATE_POSTBACK_TOKEN")) {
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

  // ---- click + redirect ----
  const provider = url.searchParams.get("provider") as Provider | null;
  const rid = url.searchParams.get("rid");
  const uid = url.searchParams.get("uid");

  if (!provider || !PROVIDERS.includes(provider) || !rid) {
    return json({ error: "provider and rid required" }, 400);
  }

  const { data: r } = await admin
    .from("restaurants")
    .select("name, latitude, longitude, city")
    .eq("id", rid)
    .maybeSingle();
  if (!r) return json({ error: "restaurant not found" }, 404);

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
    const { data: inserted } = await admin
      .from("affiliate_clicks")
      .insert({
        user_id: uid || null,
        restaurant_id: rid,
        provider,
        destination_url: dest,
      })
      .select("id")
      .single();
    clickId = inserted?.id ?? null;
  }

  // Pass click_id through as subId so network postbacks can attribute back.
  const finalUrl = clickId
    ? dest + (dest.includes("?") ? "&" : "?") + `subId1=${clickId}`
    : dest;

  return new Response(null, { status: 302, headers: { Location: finalUrl } });
});
