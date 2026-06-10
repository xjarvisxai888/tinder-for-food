'use client';

// Photo A/B insight — the data point that exists nowhere else: which of your
// photos was on screen when diners said yes or no.

import { useEffect, useState } from 'react';
import { Shell, useAccount } from '@/components/Shell';
import { supabaseBrowser } from '@/lib/supabase';

interface PhotoStat {
  photo_url: string;
  impressions: number;
  right_swipes: number;
  right_rate: number;
}

function PhotosInner() {
  const account = useAccount();
  const [stats, setStats] = useState<PhotoStat[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!account) return;
    (async () => {
      const { data } = await supabaseBrowser()
        .from('restaurant_photo_stats')
        .select('*')
        .eq('restaurant_id', account.restaurant_id)
        .order('impressions', { ascending: false });
      setStats((data ?? []) as PhotoStat[]);
      setLoading(false);
    })();
  }, [account]);

  if (!account) return null;

  return (
    <>
      <h1>Photo performance</h1>
      <p className="subtitle">
        Which photo was visible at the moment of decision. Promote your winners; replace your losers.
      </p>
      {loading ? (
        <p className="subtitle">Loading…</p>
      ) : stats.length === 0 ? (
        <div className="card">
          <p className="subtitle" style={{ marginBottom: 0 }}>
            No photo-level data yet — it accumulates as diners swipe on your card.
          </p>
        </div>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Photo</th>
              <th>Times shown</th>
              <th>Right swipes</th>
              <th>Right-swipe rate</th>
            </tr>
          </thead>
          <tbody>
            {stats.map((s) => (
              <tr key={s.photo_url} className="photo-row">
                <td>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={s.photo_url} alt="Restaurant photo" />
                </td>
                <td>{s.impressions.toLocaleString()}</td>
                <td>{s.right_swipes.toLocaleString()}</td>
                <td style={{ color: s.right_rate >= 0.5 ? 'var(--success)' : 'var(--text)' }}>
                  {(s.right_rate * 100).toFixed(1)}%
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

export default function PhotosPage() {
  return (
    <Shell>
      <PhotosInner />
    </Shell>
  );
}
