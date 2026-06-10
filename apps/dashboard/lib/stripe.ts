import Stripe from 'stripe';

export const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {
  apiVersion: '2025-02-24.acacia',
});

export const PLAN_PRICES: Record<'basic' | 'pro', string> = {
  basic: process.env.STRIPE_PRICE_BASIC!, // $29/mo
  pro: process.env.STRIPE_PRICE_PRO!, // $99/mo
};
