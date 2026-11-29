/**
 * Tests for the backup restaurant list.
 * Run with: npm test
 */

import { distanceM, SEED_PLACES, seededPlacesNear } from './seedPlaces';

describe('distanceM', () => {
  it('measures roughly 1.1 km for 0.01 degrees of latitude', () => {
    const d = distanceM(3.07, 101.6, 3.08, 101.6);
    expect(d).toBeGreaterThan(1100);
    expect(d).toBeLessThan(1120);
  });
});

describe('seededPlacesNear', () => {
  it('only returns places within the chosen distance', () => {
    // 1 km around Sunway Pyramid should leave out SS15 (about 2 km away)
    const near = seededPlacesNear(3.0727, 101.6068, 1000);
    expect(near.length).toBeGreaterThan(0);
    expect(near.some((p) => p.name === 'Gold Chilli')).toBe(false);
  });

  it('returns the whole list instead of nothing when the room is far away', () => {
    // Penang: nothing in the list is nearby
    const far = seededPlacesNear(5.4141, 100.3288, 3000);
    expect(far).toHaveLength(SEED_PLACES.length);
  });

  it('never repeats an id, because the database rejects duplicates', () => {
    const ids = SEED_PLACES.map((p) => p.osmId);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
