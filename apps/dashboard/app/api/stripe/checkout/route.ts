// Creates a Stripe subscription Checkout session for a restaurant account.
// Verifies the Supabase JWT and that the caller owns the account row.

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { getStripe, PLAN_PRICES } from '@/lib/stripe';

export async function POST(req: NextRequest) {
  try {
    const token = req.headers.get('authorization')?.replace('Bearer ', '');
    if (!token) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

    const admin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    );
    const {
      data: { user },
    } = await admin.auth.getUser(token);
    if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

    const { plan, accountId } = (await req.json()) as {
      plan?: string;
      accountId?: string;
    };
    if (plan !== 'basic' && plan !== 'pro') {
      return NextResponse.json({ error: 'invalid plan' }, { status: 400 });
    }

    const { data: account } = await admin
      .from('restaurant_accounts')
      .select('id, owner_id, stripe_customer_id')
      .eq('id', accountId)
      .single();
    if (!account || account.owner_id !== user.id) {
      return NextResponse.json({ error: 'forbidden' }, { status: 403 });
    }

    const priceId = PLAN_PRICES[plan];
    if (!priceId) {
      return NextResponse.json({ error: 'plan not configured' }, { status: 500 });
    }

    let customerId = account.stripe_customer_id;
    if (!customerId) {
      const customer = await getStripe().customers.create({
        email: user.email ?? undefined,
        metadata: { account_id: account.id },
      });
      customerId = customer.id;
      await admin
        .from('restaurant_accounts')
        .update({ stripe_customer_id: customerId })
        .eq('id', account.id);
    }

    const origin = req.headers.get('origin') ?? process.env.DASHBOARD_URL ?? 'http://localhost:3001';
    const session = await getStripe().checkout.sessions.create({
      mode: 'subscription',
      customer: customerId,
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: `${origin}/billing?status=success`,
      cancel_url: `${origin}/billing?status=cancelled`,
      metadata: { account_id: account.id, plan },
      subscription_data: { metadata: { account_id: account.id, plan } },
    });

    return NextResponse.json({ url: session.url });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'checkout failed' },
      { status: 500 },
    );
  }
}
