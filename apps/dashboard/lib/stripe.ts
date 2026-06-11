import Stripe from 'stripe';

// Lazy singleton: the Stripe constructor throws without a key, and module
// scope executes during `next build` where secrets aren't present.
// No apiVersion override — stripe-node pins the version matching the SDK.
let client: Stripe | null = null;

export function getStripe(): Stripe {
  if (!client) {
    client = new Stripe(process.env.STRIPE_SECRET_KEY!);
  }
  return client;
}

export const PLAN_PRICES: Record<'basic' | 'pro', string | undefined> = {
  basic: process.env.STRIPE_PRICE_BASIC, // $29/mo
  pro: process.env.STRIPE_PRICE_PRO, // $99/mo
};

// Derive the plan from the subscription's price id — checkout-time metadata
// goes stale when owners switch plans through the Stripe Customer Portal.
export function planFromPriceId(priceId: string | undefined): 'basic' | 'pro' | null {
  if (!priceId) return null;
  if (priceId === PLAN_PRICES.pro) return 'pro';
  if (priceId === PLAN_PRICES.basic) return 'basic';
  return null;
}
