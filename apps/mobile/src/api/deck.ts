// Restaurant data layer (client side): deck fetching via the yelp-deck edge
// function, swipe recording via the record_swipe RPC.

import { functionsUrl, supabase } from '@/lib/supabase';
import type { DeckCard, DeckResponse, SwipeDirection } from '@/types';

export async function fetchDeck(params: {
  latitude: number;
  longitude: number;
  radiusM?: number;
  page?: number;
  categories?: string;
  price?: string;
}): Promise<DeckResponse> {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) throw new Error('No session');

  const res = await fetch(functionsUrl('yelp-deck'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      latitude: params.latitude,
      longitude: params.longitude,
      radius_m: params.radiusM ?? 8000,
      page: params.page ?? 0,
      categories: params.categories,
      price: params.price,
    }),
  });

  if (res.status === 429) throw new Error('RATE_LIMITED');
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(body.error ?? `Deck fetch failed (${res.status})`);
  }
  return (await res.json()) as DeckResponse;
}

export async function getRestaurant(id: string) {
  const { data, error } = await supabase
    .from('restaurants')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function recordSwipe(args: {
  card: DeckCard;
  direction: SwipeDirection;
  sessionId: string;
  visiblePhotoUrl: string | null;
  coords: { latitude: number; longitude: number } | null;
}): Promise<void> {
  const { error } = await supabase.rpc('record_swipe', {
    p_restaurant_id: args.card.id,
    p_direction: args.direction,
    p_session_id: args.sessionId,
    p_photo_url: args.visiblePhotoUrl,
    p_campaign_id: args.card.campaign_id,
    p_lat: args.coords?.latitude ?? null,
    p_lng: args.coords?.longitude ?? null,
  });
  if (error) throw error;
}
