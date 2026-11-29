/**
 * Where the restaurant list comes from:
 *
 *   1. Google Places, via the nearby-places Edge Function. Accurate in
 *      Malaysia, with photos and ratings.
 *   2. The built-in backup list (seedPlaces.ts) if Google fails, isn't
 *      set up yet, hits its daily cap, or finds too few places.
 *
 * So the voting screen is never empty on demo day. When the backup list
 * is used, the host is told why (see `notice`), so a broken Google setup
 * doesn't go unnoticed.
 *
 * OpenStreetMap was used before but was removed: its free public servers
 * often refused or timed out, which added up to 20 seconds of waiting
 * before reaching the backup list anyway.
 */

import { supabase } from '../lib/supabase';
import { filterByCuisine, type Place } from './cuisines';
import { seededPlacesNear } from './seedPlaces';

/** Fewer than this from Google and the backup list is used instead. */
const MIN_RESULTS = 3;

export type PlaceResult = {
  places: Place[];
  /** Set when the backup list was used: the reason, to show the host. */
  notice: string | null;
};

export async function findPlaces(
  lat: number,
  lng: number,
  radiusM: number,
  cuisine: string | null
): Promise<PlaceResult> {
  let reason: string;
  try {
    const google = await fetchGooglePlaces(lat, lng, radiusM, cuisine);
    if (google.length >= MIN_RESULTS) return { places: google, notice: null };
    reason = `Google found only ${google.length} place(s) nearby. Try a wider distance or another cuisine.`;
  } catch (e: any) {
    reason = `Couldn't reach Google Places (${e?.message ?? e}).`;
  }

  console.warn(reason);
  const backup = filterByCuisine(seededPlacesNear(lat, lng, radiusM), cuisine).map((p) => ({
    ...p,
    source: 'backup' as const,
  }));
  return { places: backup, notice: `${reason} Using the backup list of places instead.` };
}

async function fetchGooglePlaces(
  lat: number,
  lng: number,
  radiusM: number,
  cuisine: string | null
): Promise<Place[]> {
  const { data, error } = await supabase.functions.invoke('nearby-places', {
    body: { lat, lng, radiusM, cuisine },
  });
  if (error) {
    let message = error.message;
    try {
      const body = await (error as any).context?.json?.();
      if (body?.error) message = body.error;
    } catch {}
    throw new Error(message);
  }

  return ((data ?? []) as any[]).map((p) => ({
    osmId: `google/${p.placeId}`,
    name: p.name,
    cuisine: p.cuisine,
    lat: p.lat,
    lng: p.lng,
    source: 'google' as const,
    address: p.address,
    rating: p.rating,
    ratingCount: p.ratingCount,
    photoUrl: p.photoUrl,
    photoAuthor: p.photoAuthor,
  }));
}
