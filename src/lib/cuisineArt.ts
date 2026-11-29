/**
 * Picture and label for a restaurant card, based on its cuisine.
 *
 * Used when there's no real photo: backup-list places never have one,
 * and only the top few Google places get one (each photo is a paid
 * request after the free amount). Also the fallback if a photo fails to
 * load, so the voting screen can't show a blank box on stage.
 *
 * Input is a backup-list tag ("chinese;noodle") or a Google place type
 * ("chinese_restaurant"). Both work because matching is by substring.
 * Pure function, no React, so it's unit tested in cuisineArt.test.ts.
 */

export type CuisineArt = { emoji: string; label: string };

// Checked in order: the first match wins, so put specific dishes before
// broad cuisines ("pizza" before "western").
const RULES: { match: string[]; emoji: string; label: string }[] = [
  { match: ['pizza'], emoji: '🍕', label: 'Pizza' },
  { match: ['burger'], emoji: '🍔', label: 'Burgers' },
  { match: ['sushi', 'japanese', 'ramen'], emoji: '🍣', label: 'Japanese' },
  { match: ['korean'], emoji: '🥘', label: 'Korean' },
  { match: ['thai'], emoji: '🍜', label: 'Thai' },
  { match: ['noodle'], emoji: '🍜', label: 'Noodles' },
  { match: ['chinese', 'dim_sum'], emoji: '🥟', label: 'Chinese' },
  { match: ['indian', 'biryani'], emoji: '🍛', label: 'Indian' },
  { match: ['malaysian', 'malay'], emoji: '🍛', label: 'Malaysian' },
  { match: ['indonesian'], emoji: '🍗', label: 'Indonesian' },
  { match: ['mexican'], emoji: '🌮', label: 'Mexican' },
  { match: ['middle_eastern', 'kebab', 'turkish', 'arab'], emoji: '🥙', label: 'Middle Eastern' },
  { match: ['coffee_shop', 'cafe', 'breakfast'], emoji: '☕', label: 'Café' },
  { match: ['western', 'american', 'steak_house', 'italian'], emoji: '🍽️', label: 'Western' },
];

const FALLBACK: CuisineArt = { emoji: '🍽️', label: 'Restaurant' };

export function cuisineArt(cuisine: string | null | undefined): CuisineArt {
  if (!cuisine) return FALLBACK;
  const tags = cuisine.toLowerCase().split(';').map((t) => t.trim());

  for (const rule of RULES) {
    if (tags.some((t) => rule.match.some((m) => t.includes(m)))) {
      return { emoji: rule.emoji, label: rule.label };
    }
  }
  return FALLBACK;
}
