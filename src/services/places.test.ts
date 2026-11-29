/**
 * Tests for where the restaurant list comes from. The network is faked,
 * so these check the fallback without calling Google.
 */

const mockInvoke = jest.fn();
jest.mock('../lib/supabase', () => ({
  supabase: { functions: { invoke: (...a: unknown[]) => mockInvoke(...a) } },
}));

import { findPlaces } from './places';

const googlePlace = (n: number) => ({
  placeId: `ChIJ${n}`,
  name: `Restoran ${n}`,
  cuisine: 'malaysian_restaurant',
  lat: 3.07,
  lng: 101.59,
  address: 'SS15, Subang Jaya',
  rating: 4.2,
  ratingCount: 300,
  photoUrl: n === 1 ? 'https://example.com/photo.jpg' : null,
  photoAuthor: n === 1 ? 'Ali' : null,
});

// Near SS15, which the backup list covers
const LAT = 3.0757;
const LNG = 101.588;

beforeEach(() => {
  mockInvoke.mockReset();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('findPlaces', () => {
  it('uses Google when it finds enough places', async () => {
    mockInvoke.mockResolvedValue({ data: [1, 2, 3, 4, 5].map(googlePlace), error: null });
    const { places, notice } = await findPlaces(LAT, LNG, 2000, 'Malay');

    expect(notice).toBeNull();
    expect(places).toHaveLength(5);
    expect(places[0]).toMatchObject({
      osmId: 'google/ChIJ1',
      source: 'google',
      rating: 4.2,
      photoUrl: 'https://example.com/photo.jpg',
    });
  });

  it('uses the backup list, and says why, when Google errors (e.g. no key yet)', async () => {
    mockInvoke.mockResolvedValue({ data: null, error: new Error('GOOGLE_MAPS_API_KEY secret is not set') });
    const { places, notice } = await findPlaces(LAT, LNG, 2000, null);

    expect(places.length).toBeGreaterThan(0);
    expect(places.every((p) => p.source === 'backup')).toBe(true);
    expect(notice).toContain('GOOGLE_MAPS_API_KEY');
  });

  it('uses the backup list when Google finds too few places', async () => {
    mockInvoke.mockResolvedValue({ data: [googlePlace(1)], error: null });
    const { places, notice } = await findPlaces(LAT, LNG, 2000, 'Thai');

    expect(places[0].source).toBe('backup');
    expect(notice).toContain('only 1 place');
  });

  it('still returns places when offline', async () => {
    mockInvoke.mockRejectedValue(new Error('Network request failed'));
    const { places } = await findPlaces(LAT, LNG, 2000, 'Chinese');
    expect(places.length).toBeGreaterThan(0);
  });
});
