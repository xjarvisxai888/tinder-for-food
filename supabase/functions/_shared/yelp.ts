// Yelp Fusion client used by edge functions. The provider interface is the
// swap point for Google Places at release: implement the same two functions.

export interface ProviderRestaurant {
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
  is_closed: boolean;
}

const YELP_BASE = "https://api.yelp.com/v3";

async function yelpFetch(path: string): Promise<unknown> {
  const key = Deno.env.get("YELP_API_KEY");
  if (!key) throw new Error("YELP_API_KEY is not set");

  const res = await fetch(`${YELP_BASE}${path}`, {
    headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
  });

  if (res.status === 429) {
    const err = new Error("YELP_RATE_LIMITED");
    (err as Error & { retryable: boolean }).retryable = true;
    throw err;
  }
  if (!res.ok) {
    throw new Error(`Yelp ${res.status}: ${await res.text()}`);
  }
  return res.json();
}

// deno-lint-ignore no-explicit-any
function mapBusiness(b: any): ProviderRestaurant {
  return {
    id: b.id,
    provider: "yelp",
    name: b.name,
    image_url: b.image_url || null,
    photos: b.image_url ? [b.image_url] : [],
    categories: (b.categories ?? []).map((c: { alias: string; title: string }) => ({
      alias: c.alias,
      title: c.title,
    })),
    price: b.price ?? null,
    rating: typeof b.rating === "number" ? b.rating : null,
    review_count: typeof b.review_count === "number" ? b.review_count : null,
    latitude: b.coordinates?.latitude,
    longitude: b.coordinates?.longitude,
    address: b.location?.address1 ?? null,
    city: b.location?.city ?? null,
    phone: b.display_phone || null,
    provider_url: b.url ?? null,
    is_closed: Boolean(b.is_closed),
  };
}

export async function searchRestaurants(params: {
  latitude: number;
  longitude: number;
  radiusM: number;
  offset: number;
  limit: number;
  categories?: string;
  price?: string; // "1,2,3"
}): Promise<{ restaurants: ProviderRestaurant[]; total: number }> {
  const q = new URLSearchParams({
    latitude: String(params.latitude),
    longitude: String(params.longitude),
    radius: String(Math.min(Math.round(params.radiusM), 40000)), // Yelp max
    limit: String(Math.min(params.limit, 50)),
    offset: String(params.offset),
    categories: params.categories || "restaurants,food",
    sort_by: "best_match",
    open_now: "true",
  });
  if (params.price) q.set("price", params.price);

  // deno-lint-ignore no-explicit-any
  const data: any = await yelpFetch(`/businesses/search?${q.toString()}`);
  const restaurants = (data.businesses ?? [])
    .map(mapBusiness)
    .filter(
      (r: ProviderRestaurant) =>
        Number.isFinite(r.latitude) && Number.isFinite(r.longitude) && !r.is_closed,
    );
  return { restaurants, total: data.total ?? restaurants.length };
}

// Details call: only made for cards actually entering a deck (gets the
// 3-photo set). Failures degrade gracefully to the single search image.
export async function getBusinessPhotos(id: string): Promise<string[]> {
  try {
    // deno-lint-ignore no-explicit-any
    const data: any = await yelpFetch(`/businesses/${encodeURIComponent(id)}`);
    return Array.isArray(data.photos) && data.photos.length > 0
      ? data.photos
      : data.image_url
        ? [data.image_url]
        : [];
  } catch {
    return [];
  }
}
