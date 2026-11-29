/**
 * The shape of a restaurant before it's saved into a room, and the
 * cuisine chips the host can pick from.
 *
 * (This used to live in overpass.ts. OpenStreetMap was removed because
 * its public servers were too unreliable in testing; restaurants now
 * come from Google Places, with seedPlaces.ts as the backup.)
 */

export type Place = {
  /** "google/ChIJ…" from Google, "seed/1" from the backup list */
  osmId: string;
  name: string;
  /** Google place type ("chinese_restaurant") or backup-list tag ("chinese") */
  cuisine: string | null;
  lat: number;
  lng: number;
  source?: 'google' | 'osm' | 'backup';
  address?: string | null;
  rating?: number | null;
  ratingCount?: number | null;
  photoUrl?: string | null;
  photoAuthor?: string | null;
};

/**
 * Cuisine chips in the UI → words to match in a place's cuisine.
 * Google does its own cuisine filtering (see the nearby-places function);
 * these are only used to filter the backup list.
 */
export const CUISINE_TAGS: Record<string, string[]> = {
  Mamak: ['indian', 'malaysian', 'asian'],
  Malay: ['malaysian', 'malay', 'indonesian'],
  Chinese: ['chinese', 'noodle', 'dim_sum'],
  Indian: ['indian', 'biryani'],
  Western: ['western', 'burger', 'pizza', 'steak_house', 'american', 'italian'],
  Japanese: ['japanese', 'sushi', 'ramen'],
  Korean: ['korean'],
  Thai: ['thai'],
  Cafe: ['coffee_shop', 'cafe', 'breakfast', 'sandwich'],
};

/**
 * Filters to a chosen cuisine. If too few places match, returns
 * everything instead — an empty voting stack is a worse outcome than a
 * loosely matched one.
 */
export function filterByCuisine(places: Place[], cuisine: string | null): Place[] {
  if (!cuisine) return places.slice(0, 20);

  const wanted = CUISINE_TAGS[cuisine] ?? [cuisine.toLowerCase()];
  const matches = places.filter((p) => {
    if (!p.cuisine) return false;
    const tags = p.cuisine.toLowerCase().split(';');
    return tags.some((t) => wanted.some((w) => t.includes(w)));
  });

  return (matches.length >= 5 ? matches : places).slice(0, 20);
}
