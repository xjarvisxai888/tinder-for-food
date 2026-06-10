// Stripe webhook: keeps restaurant_accounts.plan in sync with subscriptions.
// Signature-verified; idempotent by construction (state-setting updates).

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import type Stripe from 'stripe';
import { stripe } from '@/lib/stripe';

export async function POST(req: NextRequest) {
  const signature = req.headers.get('stripe-signature');
  if (!signature) return NextResponse.json({ error: 'missing signature' }, { status: 400 });

  let event: Stripe.Event;
  try {
    const rawBody = await req.text();
    event = stripe.webhooks.constructEvent(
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
      const plan = sub.metadata?.plan;
      if (accountId) {
        if (sub.status === 'active' && (plan === 'basic' || plan === 'pro')) {
          await admin.from('restaurant_accounts').update({ plan }).eq('id', accountId);
        } else if (['canceled', 'unpaid', 'incomplete_expired'].includes(sub.status)) {
          await admin.from('restaurant_accounts').update({ plan: 'none' }).eq('id', accountId);
        }
      }
      break;
    }
    case 'customer.subscription.deleted': {
      const sub = event.data.object as Stripe.Subscription;
      const accountId = sub.metadata?.account_id;
      if (accountId) {
        await admin.from('restaurant_accounts').update({ plan: 'none' }).eq('id', accountId);
        // Plan lapsed: stop spending their campaigns too.
        const { data: account } = await admin
          .from('restaurant_accounts')
          .select('id')
          .eq('id', accountId)
          .single();
        if (account) {
          await admin
            .from('sponsored_campaigns')
            .update({ status: 'ended' })
            .eq('account_id', accountId)
            .in('status', ['active', 'paused']);
        }
      }
      break;
    }
    default:
      break;
  }

  return NextResponse.json({ received: true });
}
