'use client';

// The core B2B pitch: swipe-level demand data no other platform has.

import { useEffect, useState } from 'react';
import {
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Shell, useAccount } from '@/components/Shell';
import { supabaseBrowser } from '@/lib/supabase';

interface DayStat {
  day: string;
  total_swipes: number;
  right_swipes: number;
  right_rate: number;
}

function OverviewInner() {
  const account = useAccount();
  const [stats, setStats] = useState<DayStat[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!account) return;
    (async () => {
      const since = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
      const { data } = await supabaseBrowser()
        .from('restaurant_daily_stats')
        .select('*')
        .eq('restaurant_id', account.restaurant_id)
        .gte('day', since)
        .order('day');
      setStats((data ?? []) as DayStat[]);
      setLoading(false);
    })();
  }, [account]);

  if (!account) return null;

  const totals = stats.reduce(
    (acc, d) => ({
      swipes: acc.swipes + d.total_swipes,
      rights: acc.rights + d.right_swipes,
    }),
    { swipes: 0, rights: 0 },
  );
  const rightRate = totals.swipes > 0 ? ((totals.rights / totals.swipes) * 100).toFixed(1) : '—';

  return (
    <>
      <h1>Overview</h1>
      <p className="subtitle">Last 30 days · {account.restaurant?.name}</p>

      <div className="grid">
        <div className="card">
          <div className="stat-label">Deck appearances</div>
          <div className="stat-value">{loading ? '…' : totals.swipes.toLocaleString()}</div>
        </div>
        <div className="card">
          <div className="stat-label">Right swipes (intent)</div>
          <div className="stat-value accent">{loading ? '…' : totals.rights.toLocaleString()}</div>
        </div>
        <div className="card">
          <div className="stat-label">Right-swipe rate</div>
          <div className="stat-value">{loading ? '…' : `${rightRate}%`}</div>
        </div>
      </div>

      <div className="card" style={{ height: 320 }}>
        <div className="stat-label" style={{ marginBottom: 12 }}>
          Daily swipes
        </div>
        {stats.length === 0 && !loading ? (
          <p className="subtitle">
            No swipe data yet. Once diners near you start swiping, demand data appears here.
          </p>
        ) : (
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={stats}>
              <XAxis dataKey="day" stroke="#a0a0a8" fontSize={12} />
              <YAxis stroke="#a0a0a8" fontSize={12} allowDecimals={false} />
              <Tooltip
                contentStyle={{ background: '#26262b', border: '1px solid #333338', borderRadius: 8 }}
              />
              <Line type="monotone" dataKey="total_swipes" stroke="#a0a0a8" dot={false} name="Appearances" />
              <Line type="monotone" dataKey="right_swipes" stroke="#ff6b4a" strokeWidth={2} dot={false} name="Right swipes" />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
    </>
  );
}

export default function OverviewPage() {
  return (
    <Shell>
      <OverviewInner />
    </Shell>
  );
}
