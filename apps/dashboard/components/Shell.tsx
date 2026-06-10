'use client';

// Auth-gated dashboard shell: nav + the owner's claimed restaurant context.
// Children receive the account via React context.

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useContext, useEffect, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase';

export interface OwnerAccount {
  id: string;
  restaurant_id: string;
  plan: 'none' | 'basic' | 'pro';
  stripe_customer_id: string | null;
  restaurant: { name: string; city: string | null } | null;
}

const AccountContext = createContext<OwnerAccount | null>(null);
export const useAccount = () => useContext(AccountContext);

const LINKS = [
  ['/overview', 'Overview'],
  ['/photos', 'Photo performance'],
  ['/campaigns', 'Sponsored swipes'],
  ['/billing', 'Billing'],
] as const;

export function Shell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [account, setAccount] = useState<OwnerAccount | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const supabase = supabaseBrowser();
    let cancelled = false;

    (async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        router.replace('/');
        return;
      }
      const { data } = await supabase
        .from('restaurant_accounts')
        .select('id, restaurant_id, plan, stripe_customer_id, restaurants(name, city)')
        .order('created_at')
        .limit(1)
        .maybeSingle();
      if (cancelled) return;
      if (data) {
        setAccount({
          id: data.id,
          restaurant_id: data.restaurant_id,
          plan: data.plan,
          stripe_customer_id: data.stripe_customer_id,
          restaurant: (data.restaurants as unknown as OwnerAccount['restaurant']) ?? null,
        });
      }
      setLoaded(true);
      if (!data && pathname !== '/claim') router.replace('/claim');
    })();

    return () => {
      cancelled = true;
    };
  }, [router, pathname]);

  if (!loaded && pathname !== '/claim') {
    return <div className="auth-wrap">Loading…</div>;
  }

  return (
    <AccountContext.Provider value={account}>
      <div className="shell">
        <aside className="sidebar">
          <div className="logo">
            Munch <span>Match</span>
          </div>
          {account?.restaurant && (
            <div style={{ color: 'var(--text-muted)', fontSize: 13, marginBottom: 12 }}>
              {account.restaurant.name}
            </div>
          )}
          {LINKS.map(([href, label]) => (
            <Link key={href} href={href} className={`navlink ${pathname === href ? 'active' : ''}`}>
              {label}
            </Link>
          ))}
          <button
            className="secondary"
            style={{ marginTop: 'auto' }}
            onClick={async () => {
              await supabaseBrowser().auth.signOut();
              router.replace('/');
            }}
          >
            Sign out
          </button>
        </aside>
        <main className="main">{children}</main>
      </div>
    </AccountContext.Provider>
  );
}
