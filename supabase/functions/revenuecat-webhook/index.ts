// RevenueCat webhook -> entitlements table. RevenueCat app_user_id is set to
// the Supabase auth uid by the mobile app (Purchases.logIn(session.user.id)).
//
// Ordering: all writes go through the apply_entitlement RPC, which only
// applies an event if it is newer than the last applied one — RevenueCat
// retries and out-of-order delivery are therefore harmless.

import { createClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../_shared/http.ts";

const GRANT_EVENTS = new Set([
  "INITIAL_PURCHASE",
  "RENEWAL",
  "UNCANCELLATION",
  "NON_RENEWING_PURCHASE",
  "PRODUCT_CHANGE",
]);

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

  const payload = await req.json().catch(() => null);
  const event = payload?.event;
  if (!event?.type) return json({ error: "malformed event" }, 400);

  const eventAt = new Date(
    Number(event.event_timestamp_ms) || Date.now(),
  ).toISOString();

  // TRANSFER fires when Purchases.logIn moves a purchase between app user ids
  // (e.g. guest upgraded to a real account): re-point the entitlement rows.
  if (event.type === "TRANSFER") {
    const from: string[] = Array.isArray(event.transferred_from) ? event.transferred_from : [];
    const to: string[] = Array.isArray(event.transferred_to) ? event.transferred_to : [];
    const fromIds = from.filter((id) => UUID_RE.test(id));
    const toId = to.find((id) => UUID_RE.test(id));
    if (fromIds.length > 0 && toId) {
      const { data: rows } = await admin
        .from("entitlements")
        .select("entitlement, expires_at")
        .in("user_id", fromIds);
      for (const row of rows ?? []) {
        const { error } = await admin.rpc("apply_entitlement", {
          p_user: toId,
          p_entitlement: row.entitlement,
          p_expires_at: row.expires_at,
          p_event_at: eventAt,
        });
        if (error) return json({ error: error.message }, 500);
      }
      await admin.from("entitlements").delete().in("user_id", fromIds);
    }
    return json({ ok: true });
  }

  if (!event.app_user_id) return json({ error: "malformed event" }, 400);
  // Anonymous RevenueCat ids (never logged in) can't map to a Supabase user.
  if (!UUID_RE.test(String(event.app_user_id))) {
    return json({ ok: true, skipped: "non-uuid app_user_id" });
  }

  const userId = event.app_user_id as string;
  const entitlements: string[] = Array.isArray(event.entitlement_ids)
    ? event.entitlement_ids
    : event.entitlement_id
      ? [event.entitlement_id]
      : ["plus"];

  // Refund via support => immediate revoke. Plain CANCELLATION just turns
  // auto-renew off (access runs to expiration); BILLING_ISSUE starts the
  // store grace period — neither revokes here, EXPIRATION will.
  const isRevoke =
    event.type === "EXPIRATION" ||
    (event.type === "CANCELLATION" && event.cancel_reason === "CUSTOMER_SUPPORT");

  if (GRANT_EVENTS.has(event.type)) {
    const expiresAt = event.expiration_at_ms
      ? new Date(Number(event.expiration_at_ms)).toISOString()
      : new Date(Date.now() + 31 * 86400000).toISOString();
    for (const entitlement of entitlements) {
      const { error } = await admin.rpc("apply_entitlement", {
        p_user: userId,
        p_entitlement: entitlement,
        p_expires_at: expiresAt,
        p_event_at: eventAt,
      });
      if (error) return json({ error: error.message }, 500);
    }
  } else if (isRevoke) {
    for (const entitlement of entitlements) {
      const { error } = await admin.rpc("apply_entitlement", {
        p_user: userId,
        p_entitlement: entitlement,
        p_expires_at: eventAt, // expire as of the event, not wall-clock now
        p_event_at: eventAt,
      });
      if (error) return json({ error: error.message }, 500);
    }
  }

  return json({ ok: true });
});
