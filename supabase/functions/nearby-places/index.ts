/**
 * nearby-places — Supabase Edge Function
 *
 * Finds restaurants near a point with Google Places API (New) and
 * returns them with rating, address and a photo.
 *
 * Why it runs here and not in the app: the Google key lives in a
 * Supabase secret (GOOGLE_MAPS_API_KEY), so it can't be pulled out of
 * the app and used on our billing account.
 *
 * COST CONTROL (Google bills per request after the free monthly amount):
 *   - One search per room. Asking for rating/userRatingCount makes it the
 *     "Nearby Search Enterprise" tier: 1,000 free a month.
 *   - Each photo is a separate request with its own 1,000 free a month,
 *     so only the top MAX_PHOTOS places get one. The rest show the
 *     cuisine emoji like before.
 *   - Also set daily quota caps in Google Cloud (see the setup guide),
 *     so a bug can never run up a bill.
 *
 * Works with a normal (billing) key or the free Maps Demo Key. The Demo
 * Key has no user photos, so cards show the cuisine emoji instead.
 *
 * Deploy: Supabase dashboard → Edge Functions → Deploy a new function →
 * Via Editor → name it "nearby-places" → paste this file → Deploy.
 */

const KEY = Deno.env.get('GOOGLE_MAPS_API_KEY');
const MAX_PHOTOS = Number(Deno.env.get('MAX_PHOTOS') ?? 8);

const BASIC_FIELDS = [
  'places.id',
  'places.displayName',
  'places.location',
  'places.primaryType',
  'places.formattedAddress',
  'places.businessStatus',
];
// Photos and ratings come from Google users. The free Maps Demo Key
// doesn't include user-generated content, so if Google refuses these
// fields we ask again without them (see searchWithFallback below).
const FULL_FIELDS = [...BASIC_FIELDS, 'places.photos', 'places.rating', 'places.userRatingCount'];

/**
 * App cuisine chips → Google place types.
 * Mamak has no Google type, so it uses a text search for "mamak" instead.
 */
const TYPES: Record<string, string[]> = {
  Malay: ['malaysian_restaurant', 'indonesian_restaurant'],
  Chinese: ['chinese_restaurant'],
  Indian: ['indian_restaurant'],
  Western: ['american_restaurant', 'italian_restaurant', 'hamburger_restaurant', 'pizza_restaurant', 'steak_house'],
  Japanese: ['japanese_restaurant', 'sushi_restaurant', 'ramen_restaurant'],
  Korean: ['korean_restaurant'],
  Thai: ['thai_restaurant'],
  Cafe: ['cafe', 'coffee_shop'],
};
const ANYTHING = ['restaurant', 'cafe', 'food_court'];
const TEXT_QUERIES: Record<string, string> = { Mamak: 'mamak restaurant' };

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

type GooglePlace = {
  id: string;
  displayName?: { text: string };
  location?: { latitude: number; longitude: number };
  primaryType?: string;
  formattedAddress?: string;
  businessStatus?: string;
  rating?: number;
  userRatingCount?: number;
  photos?: { name: string; authorAttributions?: { displayName?: string }[] }[];
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (!KEY) return reply(500, { error: 'GOOGLE_MAPS_API_KEY secret is not set' });

  let lat: number, lng: number, radiusM: number, cuisine: string | null;
  try {
    ({ lat, lng, radiusM, cuisine } = await req.json());
  } catch {
    return reply(400, { error: 'Send JSON: { lat, lng, radiusM, cuisine }' });
  }
  if (typeof lat !== 'number' || typeof lng !== 'number') return reply(400, { error: 'lat and lng are required' });
  const radius = Math.min(Math.max(Number(radiusM) || 2000, 100), 50000);

  const circle = { center: { latitude: lat, longitude: lng }, radius };
  const textQuery = cuisine ? TEXT_QUERIES[cuisine] : undefined;

  const search = (fields: string[]) =>
    textQuery
      ? fetch('https://places.googleapis.com/v1/places:searchText', {
          method: 'POST',
          headers: headersFor(fields),
          // Text search can only *bias* to a circle, so far-away results
          // are filtered out below.
          body: JSON.stringify({ textQuery, locationBias: { circle }, pageSize: 20, regionCode: 'MY' }),
          signal: AbortSignal.timeout(10000),
        })
      : fetch('https://places.googleapis.com/v1/places:searchNearby', {
          method: 'POST',
          headers: headersFor(fields),
          body: JSON.stringify({
            includedTypes: (cuisine && TYPES[cuisine]) || ANYTHING,
            locationRestriction: { circle },
            maxResultCount: 20,
            rankPreference: 'POPULARITY',
            regionCode: 'MY',
          }),
          signal: AbortSignal.timeout(10000),
        });

  try {
    // Ask for photos + ratings. If Google refuses (e.g. on a Demo Key),
    // ask once more for the basics: accurate places matter more.
    let res = await search(FULL_FIELDS);
    let json = await res.json();
    if (!res.ok && (res.status === 400 || res.status === 403)) {
      console.warn('Full fields refused, retrying without photos/ratings:', json?.error?.message);
      res = await search(BASIC_FIELDS);
      json = await res.json();
    }
    if (!res.ok) return reply(502, { error: json?.error?.message ?? `Google returned ${res.status}` });

    const places = ((json.places ?? []) as GooglePlace[])
      .filter((p) => p.displayName?.text && p.location)
      .filter((p) => !p.businessStatus || p.businessStatus === 'OPERATIONAL')
      .filter((p) => distanceM(lat, lng, p.location!.latitude, p.location!.longitude) <= radius);

    // Photos for the top few only (see COST CONTROL above)
    const photoUrls = await Promise.all(
      places.map((p, i) => (i < MAX_PHOTOS && p.photos?.[0] ? photoUrl(p.photos[0].name) : null))
    );

    return reply(
      200,
      places.map((p, i) => ({
        placeId: p.id,
        name: p.displayName!.text,
        cuisine: p.primaryType ?? null,
        lat: p.location!.latitude,
        lng: p.location!.longitude,
        address: p.formattedAddress ?? null,
        rating: p.rating ?? null,
        ratingCount: p.userRatingCount ?? null,
        photoUrl: photoUrls[i],
        photoAuthor: photoUrls[i] ? p.photos?.[0]?.authorAttributions?.[0]?.displayName ?? null : null,
      }))
    );
  } catch (e) {
    return reply(504, { error: String(e) });
  }
});

function headersFor(fields: string[]) {
  return {
    'Content-Type': 'application/json',
    'X-Goog-Api-Key': KEY!,
    'X-Goog-FieldMask': fields.join(','),
  };
}

/** Asks Google for a direct image link, so the key never goes to the phone. */
async function photoUrl(photoName: string): Promise<string | null> {
  try {
    const url = `https://places.googleapis.com/v1/${photoName}/media?maxWidthPx=800&skipHttpRedirect=true&key=${KEY}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const json = await res.json();
    return json.photoUri ?? null;
  } catch {
    return null; // a missing photo just shows the emoji
  }
}

function distanceM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
