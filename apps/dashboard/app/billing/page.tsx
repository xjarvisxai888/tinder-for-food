'use client';

// Stripe subscription checkout for the analytics + campaigns plans.

import { useState } from 'react';
import { Shell, useAccount } from '@/components/Shell';
import { supabaseBrowser } from '@/lib/supabase';

const PLANS = [
  {
    id: 'basic' as const,
    name: 'Basic',
    price: '$29/mo',
    features: ['Swipe analytics', 'Photo performance', '1 sponsored campaign at a time'],
  },
  {
    id: 'pro' as const,
    name: 'Pro',
    price: '$99/mo',
    features: [
      'Everything in Basic',
      'Unlimited campaigns',
      'Demographic & time-of-day insights',
      'Priority deck placement',
    ],
  },
];

function BillingInner() {
  const account = useAccount();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!account) return null;

  const checkout = async (plan: 'basic' | 'pro') => {
    setBusy(plan);
    setError(null);
    try {
      const {
        data: { session },
      } = await supabaseBrowser().auth.getSession();
      if (!session) throw new Error('Session expired — sign in again.');

      const res = await fetch('/api/stripe/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ plan, accountId: account.id }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? 'Checkout failed');
      window.location.href = body.url;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Checkout failed');
      setBusy(null);
    }
  };

  return (
    <>
      <h1>Billing</h1>
      <p className="subtitle">
        Current plan: <strong style={{ color: 'var(--text)' }}>{account.plan}</strong>
      </p>
      <div className="grid">
        {PLANS.map((p) => (
          <div className="card" key={p.id}>
            <div className="stat-label">{p.name}</div>
            <div className="stat-value accent">{p.price}</div>
            <ul style={{ margin: '12px 0 16px 18px', color: 'var(--text-muted)', fontSize: 14 }}>
              {p.features.map((f) => (
                <li key={f} style={{ marginBottom: 6 }}>
                  {f}
                </li>
              ))}
            </ul>
            <button
              disabled={busy !== null || account.plan === p.id}
              onClick={() => checkout(p.id)}
            >
              {account.plan === p.id ? 'Current plan' : busy === p.id ? 'Redirecting…' : `Choose ${p.name}`}
            </button>
          </div>
        ))}
      </div>
      {error && <p className="error">{error}</p>}
    </>
  );
}

export default function BillingPage() {
  return (
    <Shell>
      <BillingInner />
    </Shell>
  );
}
