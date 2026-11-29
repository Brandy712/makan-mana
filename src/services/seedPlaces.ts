/**
 * Backup restaurant list, used when Google Places is down, not set up,
 * over its daily cap, or finds too few places.
 *
 * Names come from published food guides for Sunway Pyramid, SS15 and the
 * area around Taylor's Lakeside campus (checked Nov 2026). Restaurants do
 * close, so check the list against Google Maps before your demo.
 *
 * HONEST LIMITATION for your report: coordinates are AREA centres
 * (Sunway Pyramid / SS15 / Taylor's Lakeside), not exact shop locations.
 * The app only uses them to decide which places are within range, so
 * area-level accuracy is enough. Cuisine values are simple tags ("chinese")
 * that the cuisine chips filter with filterByCuisine() in cuisines.ts.
 */

import type { Place } from './cuisines';

// Approximate area centres.
const SUNWAY_PYRAMID = { lat: 3.0727, lng: 101.6068 };
const SS15 = { lat: 3.0757, lng: 101.588 };
const TAYLORS_LAKESIDE = { lat: 3.0646, lng: 101.617 };

type Area = { lat: number; lng: number };

function at(area: Area, id: number, name: string, cuisine: string): Place {
  return { osmId: `seed/${id}`, name, cuisine, lat: area.lat, lng: area.lng };
}

export const SEED_PLACES: Place[] = [
  // Sunway Pyramid and Bandar Sunway
  at(SUNWAY_PYRAMID, 1, 'Dragon-i (Sunway Pyramid)', 'chinese'),
  at(SUNWAY_PYRAMID, 2, 'Putien (Sunway Pyramid)', 'chinese'),
  at(SUNWAY_PYRAMID, 3, 'Jordan Hong Kong Restaurant', 'chinese'),
  at(SUNWAY_PYRAMID, 4, 'Tea Garden (Sunway Pyramid)', 'chinese'),
  at(SUNWAY_PYRAMID, 5, "A'Decade", 'malaysian'),
  at(SUNWAY_PYRAMID, 6, "Morganfield's (Sunway Pyramid)", 'western;american'),
  at(SUNWAY_PYRAMID, 7, 'Brotzeit (Sunway Pyramid)', 'western'),
  at(SUNWAY_PYRAMID, 8, 'MyeongDong Topokki', 'korean'),
  at(SUNWAY_PYRAMID, 9, 'Hana Dining Sake Bar', 'japanese'),
  at(SUNWAY_PYRAMID, 10, 'Taste Enclave Sunway Pyramid', 'malaysian;asian'),
  at(SUNWAY_PYRAMID, 11, 'Garage 51', 'coffee_shop;western'),

  // SS15 Subang Jaya
  at(SS15, 12, 'Gold Chilli', 'chinese'),
  at(SS15, 13, 'Uncle Soon Fried Rice', 'chinese'),
  at(SS15, 14, 'Ooi Noodle House', 'chinese;noodle'),
  at(SS15, 15, 'Jibril', 'malaysian'),
  at(SS15, 16, 'RATA', 'malaysian;western'),
  at(SS15, 17, 'JS Mamak Lorong', 'indian;malaysian'),
  at(SS15, 18, 'Silva Tandoori Corner', 'indian'),
  at(SS15, 19, 'Warong Samad', 'malay'),
  at(SS15, 20, 'Mad Bebek', 'indonesian'),
  at(SS15, 21, 'Fowlboys', 'western;american'),
  at(SS15, 22, 'Big Brooklyn Pizza', 'pizza'),
  at(SS15, 23, 'Cor Blimey', 'western'),
  at(SS15, 24, 'Nomms', 'western'),
  at(SS15, 25, 'Chachi Mexican Street Food', 'mexican'),
  at(SS15, 26, 'Twins DakGalbi', 'korean'),
  at(SS15, 27, 'Every Thai Restaurant', 'thai'),
  at(SS15, 28, 'Beef Bowl MY', 'japanese'),
  at(SS15, 29, 'Oregi', 'middle_eastern'),
  at(SS15, 30, 'Asia Cafe', 'malaysian;asian'),

  // Taylor's Lakeside campus
  at(TAYLORS_LAKESIDE, 31, "Jom Tarik Bistro (Taylor's)", 'indian;malaysian'),
  at(TAYLORS_LAKESIDE, 32, 'Face To Face Noodle House', 'chinese;noodle'),
  at(TAYLORS_LAKESIDE, 33, "Ecoba Cafe (Taylor's)", 'coffee_shop;western;pizza'),
];

/** Straight-line distance in metres (haversine formula). */
export function distanceM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/**
 * Backup places within the chosen distance. If the room is somewhere this
 * list doesn't cover, return the whole list rather than nothing: an empty
 * voting screen would end the demo.
 */
export function seededPlacesNear(lat: number, lng: number, radiusM: number): Place[] {
  const near = SEED_PLACES.filter((p) => distanceM(lat, lng, p.lat, p.lng) <= radiusM);
  return near.length > 0 ? near : SEED_PLACES;
}
