/**
 * Tests for the restaurant card artwork.
 * Run with: npm test
 */

import { cuisineArt } from './cuisineArt';

describe('cuisineArt', () => {
  it('matches a single cuisine tag', () => {
    expect(cuisineArt('chinese')).toEqual({ emoji: '🥟', label: 'Chinese' });
  });

  it('handles OSM multi-value tags separated by semicolons', () => {
    expect(cuisineArt('coffee_shop;western;pizza').label).toBe('Pizza');
  });

  it('prefers the specific dish over the broad cuisine', () => {
    expect(cuisineArt('western;burger').label).toBe('Burgers');
  });

  it('falls back to a generic plate for missing or unknown cuisines', () => {
    expect(cuisineArt(null).label).toBe('Restaurant');
    expect(cuisineArt('fusion_something').label).toBe('Restaurant');
  });

  it('understands Google place types too', () => {
    expect(cuisineArt('malaysian_restaurant').label).toBe('Malaysian');
    expect(cuisineArt('hamburger_restaurant').label).toBe('Burgers');
    expect(cuisineArt('ramen_restaurant').label).toBe('Japanese');
    expect(cuisineArt('coffee_shop').label).toBe('Café');
    expect(cuisineArt('fast_food_restaurant').label).toBe('Restaurant');
  });
});
