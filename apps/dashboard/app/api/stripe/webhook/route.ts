// Stripe webhook: keeps restaurant_accounts.plan in sync with subscriptions.
// Signature-verified; idempotent by construction (state-setting updates).

import { NextRequest, NextResponse } from 'next/server';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type Stripe from 'stripe';
import { getStripe, planFromPriceId } from '@/lib/stripe';

const INACTIVE_STATUSES = ['canceled', 'unpaid', 'incomplete_expired'];

// A lapsed plan must also stop the account's campaigns from spending.
async function downgradeAccount(admin: SupabaseClient, accountId: string) {
  await admin.from('restaurant_accounts').update({ plan: 'none' }).eq('id', accountId);
  await admin
    .from('sponsored_campaigns')
    .update({ status: 'ended' })
    .eq('account_id', accountId)
    .in('status', ['active', 'paused']);
}

export async function POST(req: NextRequest) {
  const signature = req.headers.get('stripe-signature');
  if (!signature) return NextResponse.json({ error: 'missing signature' }, { status: 400 });

  let event: Stripe.Event;
  try {
    const rawBody = await req.text();
    event = getStripe().webhooks.constructEvent(
      rawBody,
      signature,
      process.env.STRIPE_WEBHOOK_SECRET!,
    );
  } catch {
    return NextResponse.json({ error: 'invalid signature' }, { status: 400 });
  }

  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );

  switch (event.type) {
    case 'checkout.session.completed': {
      const session = event.data.object as Stripe.Checkout.Session;
      const accountId = session.metadata?.account_id;
      const plan = session.metadata?.plan;
      if (accountId && (plan === 'basic' || plan === 'pro')) {
        await admin.from('restaurant_accounts').update({ plan }).eq('id', accountId);
      }
      break;
    }
    case 'customer.subscription.updated': {
      const sub = event.data.object as Stripe.Subscription;
      const accountId = sub.metadata?.account_id;
      if (!accountId) break;
      if (sub.status === 'active') {
        const plan = planFromPriceId(sub.items.data[0]?.price?.id);
        if (plan) {
          await admin.from('restaurant_accounts').update({ plan }).eq('id', accountId);
        }
      } else if (INACTIVE_STATUSES.includes(sub.status)) {
        await downgradeAccount(admin, accountId);
      }
      break;
    }
    case 'customer.subscription.deleted': {
      const sub = event.data.object as Stripe.Subscription;
      const accountId = sub.metadata?.account_id;
      if (accountId) await downgradeAccount(admin, accountId);
      break;
    }
    default:
      break;
  }

  return NextResponse.json({ received: true });
}
