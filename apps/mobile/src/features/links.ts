// Outbound monetized links. The client POSTs to the affiliate-redirect edge
// function with its JWT — the click is logged server-side attributed to the
// *verified* user (a uid query param would be spoofable) — then opens the
// returned affiliate-wrapped URL. Universal links escalate to the provider's
// native app when installed.

import * as WebBrowser from 'expo-web-browser';
import { functionsUrl, supabase } from '@/lib/supabase';
import type { DeliveryProvider, ReservationProvider, Restaurant } from '@/types';

export const DELIVERY_PROVIDERS: { id: DeliveryProvider; label: string }[] = [
  { id: 'doordash', label: 'DoorDash' },
  { id: 'ubereats', label: 'Uber Eats' },
  { id: 'grubhub', label: 'Grubhub' },
];

export const RESERVATION_PROVIDERS: { id: ReservationProvider; label: string }[] = [
  { id: 'opentable', label: 'OpenTable' },
  { id: 'resy', label: 'Resy' },
];

export async function openMonetizedLink(
  provider: DeliveryProvider | ReservationProvider,
  restaurant: Pick<Restaurant, 'id'>,
): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('No session');

  const res = await fetch(functionsUrl('affiliate-redirect'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ provider, rid: restaurant.id }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.url) {
    throw new Error(body?.error ?? 'Could not open link');
  }
  await WebBrowser.openBrowserAsync(body.url);
}
