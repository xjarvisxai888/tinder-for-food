// RevenueCat webhook -> entitlements table. RevenueCat app_user_id is set to
// the Supabase auth uid by the mobile app (Purchases.logIn(session.user.id)).

import { createClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../_shared/http.ts";

const GRANT_EVENTS = new Set([
  "INITIAL_PURCHASE",
  "RENEWAL",
  "UNCANCELLATION",
  "NON_RENEWING_PURCHASE",
  "PRODUCT_CHANGE",
]);
const REVOKE_EVENTS = new Set(["EXPIRATION", "BILLING_ISSUE"]);

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  const expected = `Bearer ${Deno.env.get("REVENUECAT_WEBHOOK_TOKEN")}`;
  if (req.headers.get("Authorization") !== expected) {
    return json({ error: "forbidden" }, 403);
  }

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const payload = await req.json();
  const event = payload?.event;
  if (!event?.type || !event?.app_user_id) {
    return json({ error: "malformed event" }, 400);
  }

  // Anonymous RevenueCat ids (never logged in) can't map to a Supabase user.
  if (String(event.app_user_id).startsWith("$RCAnonymousID:")) {
    return json({ ok: true, skipped: "anonymous app_user_id" });
  }

  const userId = event.app_user_id as string;
  const entitlements: string[] = Array.isArray(event.entitlement_ids)
    ? event.entitlement_ids
    : event.entitlement_id
      ? [event.entitlement_id]
      : ["plus"];

  if (GRANT_EVENTS.has(event.type)) {
    const expiresAt = event.expiration_at_ms
      ? new Date(Number(event.expiration_at_ms)).toISOString()
      : new Date(Date.now() + 31 * 86400000).toISOString();

    const { error } = await admin.from("entitlements").upsert(
      entitlements.map((entitlement) => ({
        user_id: userId,
        entitlement,
        expires_at: expiresAt,
        updated_at: new Date().toISOString(),
      })),
    );
    if (error) return json({ error: error.message }, 500);
  } else if (REVOKE_EVENTS.has(event.type)) {
    const { error } = await admin
      .from("entitlements")
      .update({ expires_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("user_id", userId)
      .in("entitlement", entitlements);
    if (error) return json({ error: error.message }, 500);
  }
  // CANCELLATION = auto-renew off; access remains until expiration_at, so no-op.

  return json({ ok: true });
});
