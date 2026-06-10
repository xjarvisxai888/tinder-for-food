'use client';

// Sponsored Swipes: pay-per-right-swipe campaigns. Creating campaigns
// requires an active plan (enforced again by RLS server-side).

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Shell, useAccount } from '@/components/Shell';
import { supabaseBrowser } from '@/lib/supabase';

interface Campaign {
  id: string;
  status: 'active' | 'paused' | 'exhausted' | 'ended';
  budget_cents: number;
  spent_cents: number;
  cost_per_right_swipe_cents: number;
  radius_m: number;
  ends_at: string;
}

function CampaignsInner() {
  const account = useAccount();
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [budget, setBudget] = useState('100');
  const [cps, setCps] = useState('25');
  const [radius, setRadius] = useState('8000');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!account) return;
    const { data } = await supabaseBrowser()
      .from('sponsored_campaigns')
      .select('*')
      .eq('account_id', account.id)
      .order('created_at', { ascending: false });
    setCampaigns((data ?? []) as Campaign[]);
  }, [account]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!account) return null;

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await supabaseBrowser().from('sponsored_campaigns').insert({
      account_id: account.id,
      restaurant_id: account.restaurant_id,
      budget_cents: Math.round(Number(budget) * 100),
      cost_per_right_swipe_cents: Math.round(Number(cps)),
      radius_m: Number(radius),
    });
    setBusy(false);
    if (error) {
      setError(
        error.message.includes('row-level security')
          ? 'An active plan is required to run campaigns — see Billing.'
          : error.message,
      );
    } else {
      await load();
    }
  };

  const setStatus = async (id: string, status: 'active' | 'paused' | 'ended') => {
    await supabaseBrowser().from('sponsored_campaigns').update({ status }).eq('id', id);
    await load();
  };

  return (
    <>
      <h1>Sponsored swipes</h1>
      <p className="subtitle">
        Your card is inserted into nearby decks. You only pay when a diner swipes right —
        never for a pass.
      </p>

      {account.plan === 'none' && (
        <div className="card" style={{ marginBottom: 20 }}>
          <p style={{ marginBottom: 12 }}>
            Campaigns require an active subscription.
          </p>
          <Link className="btn" href="/billing">
            Choose a plan
          </Link>
        </div>
      )}

      <form className="card" onSubmit={create} style={{ marginBottom: 24 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr auto', gap: 12, alignItems: 'end' }}>
          <div>
            <label>Total budget ($)</label>
            <input type="number" min="10" step="5" value={budget} onChange={(e) => setBudget(e.target.value)} />
          </div>
          <div>
            <label>Cost per right-swipe (¢)</label>
            <input type="number" min="5" max="200" value={cps} onChange={(e) => setCps(e.target.value)} />
          </div>
          <div>
            <label>Radius (meters)</label>
            <input type="number" min="1000" max="40000" step="1000" value={radius} onChange={(e) => setRadius(e.target.value)} />
          </div>
          <button type="submit" disabled={busy || account.plan === 'none'}>
            Launch
          </button>
        </div>
        {error && <p className="error">{error}</p>}
      </form>

      <table>
        <thead>
          <tr>
            <th>Status</th>
            <th>Budget</th>
            <th>Spent</th>
            <th>Per right-swipe</th>
            <th>Radius</th>
            <th>Ends</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {campaigns.map((c) => (
            <tr key={c.id}>
              <td>
                <span className={`pill ${c.status}`}>{c.status}</span>
              </td>
              <td>${(c.budget_cents / 100).toFixed(2)}</td>
              <td>${(c.spent_cents / 100).toFixed(2)}</td>
              <td>{c.cost_per_right_swipe_cents}¢</td>
              <td>{(c.radius_m / 1609.34).toFixed(1)} mi</td>
              <td>{new Date(c.ends_at).toLocaleDateString()}</td>
              <td>
                {c.status === 'active' && (
                  <button className="secondary" onClick={() => setStatus(c.id, 'paused')}>
                    Pause
                  </button>
                )}
                {c.status === 'paused' && (
                  <button className="secondary" onClick={() => setStatus(c.id, 'active')}>
                    Resume
                  </button>
                )}
              </td>
            </tr>
          ))}
          {campaigns.length === 0 && (
            <tr>
              <td colSpan={7} style={{ color: 'var(--text-muted)' }}>
                No campaigns yet.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </>
  );
}

export default function CampaignsPage() {
  return (
    <Shell>
      <CampaignsInner />
    </Shell>
  );
}
