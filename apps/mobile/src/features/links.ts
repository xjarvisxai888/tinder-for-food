// Outbound monetized links. Everything routes through the affiliate-redirect
// edge function so every click is logged and affiliate-wrapped server-side;
// the 302 destination opens the provider's app via universal links when
// installed, web otherwise.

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
  const { data } = await supabase.auth.getUser();
  const uid = data.user?.id ?? '';
  const url =
    `${functionsUrl('affiliate-redirect')}?provider=${provider}` +
    `&rid=${encodeURIComponent(restaurant.id)}&uid=${encodeURIComponent(uid)}`;
  // In-app browser follows the 302; universal links escalate to native apps.
  await WebBrowser.openBrowserAsync(url);
}
