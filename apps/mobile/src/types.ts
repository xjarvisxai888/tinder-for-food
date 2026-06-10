export interface Restaurant {
  id: string;
  provider: string;
  name: string;
  image_url: string | null;
  photos: string[];
  categories: { alias: string; title: string }[];
  price: string | null;
  rating: number | null;
  review_count: number | null;
  latitude: number;
  longitude: number;
  address: string | null;
  city: string | null;
  phone: string | null;
  provider_url: string | null;
}

export interface DeckCard extends Restaurant {
  sponsored: boolean;
  campaign_id: string | null;
  distance_m: number;
}

export type SwipeDirection = 'left' | 'right';

export interface Lobby {
  id: string;
  code: string;
  host_id: string;
  status: 'open' | 'swiping' | 'matched' | 'closed';
  latitude: number;
  longitude: number;
  radius_m: number;
  created_at: string;
  expires_at: string;
}

export interface LobbyMember {
  lobby_id: string;
  user_id: string;
  joined_at: string;
  profiles?: { username: string | null } | null;
}

export interface GroupMatch {
  lobby_id: string;
  restaurant_id: string;
  matched_at: string;
}

export interface DeckResponse {
  cards: DeckCard[];
  total: number;
  page: number;
  exhausted: boolean;
}

export type DeliveryProvider = 'doordash' | 'ubereats' | 'grubhub';
export type ReservationProvider = 'opentable' | 'resy';
