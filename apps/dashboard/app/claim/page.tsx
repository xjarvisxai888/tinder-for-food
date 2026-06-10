'use client';

// Claim flow (demo: instant claim by searching the cached restaurant pool;
// production adds verification — phone call to the listed number / EV docs).

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Shell } from '@/components/Shell';
import { supabaseBrowser } from '@/lib/supabase';

interface Result {
  id: string;
  name: string;
  address: string | null;
  city: string | null;
}

export default function ClaimPage() {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Result[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { data, error } = await supabaseBrowser()
      .from('restaurants')
      .select('id, name, address, city')
      .ilike('name', `%${query}%`)
      .limit(10);
    setBusy(false);
    if (error) setError(error.message);
    else setResults(data ?? []);
  };

  const claim = async (restaurantId: string) => {
    setBusy(true);
    const supabase = supabaseBrowser();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      router.replace('/');
      return;
    }
    const { error } = await supabase
      .from('restaurant_accounts')
      .insert({ owner_id: user.id, restaurant_id: restaurantId });
    setBusy(false);
    if (error) setError(error.message);
    else router.replace('/overview');
  };

  return (
    <Shell>
      <h1>Claim your restaurant</h1>
      <p className="subtitle">
        Search for your restaurant as diners see it. Only restaurants that have appeared in
        nearby decks are in the pool.
      </p>
      <form onSubmit={search} className="card" style={{ display: 'flex', gap: 8 }}>
        <input
          placeholder="Restaurant name…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          required
        />
        <button type="submit" disabled={busy} style={{ width: 140 }}>
          Search
        </button>
      </form>
      {error && <p className="error">{error}</p>}
      {results.length > 0 && (
        <table style={{ marginTop: 20 }}>
          <thead>
            <tr>
              <th>Name</th>
              <th>Address</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {results.map((r) => (
              <tr key={r.id}>
                <td>{r.name}</td>
                <td>
                  {[r.address, r.city].filter(Boolean).join(', ')}
                </td>
                <td>
                  <button disabled={busy} onClick={() => claim(r.id)}>
                    This is mine
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Shell>
  );
}
