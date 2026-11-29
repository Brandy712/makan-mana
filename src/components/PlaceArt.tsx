/**
 * The picture at the top of a restaurant card, plus the credits Google
 * requires when its data is shown outside a Google map.
 *
 *  - Google photo if there is one, with the photographer's name on it
 *    (Google's rules: the author must be credited where the photo shows).
 *  - Otherwise, or if the photo fails to load, the cuisine emoji, so the
 *    card never shows a blank box on stage.
 */

import { useState } from 'react';
import { Image, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { cuisineArt } from '../lib/cuisineArt';
import { colors } from '../lib/theme';
import type { Candidate } from '../services/rooms';

export function PlaceArt({
  place,
  emojiSize = 110,
  style,
  creditInside = true,
}: {
  place: Candidate;
  emojiSize?: number;
  /** Overrides the default card-top shape, e.g. a circle on the result screen */
  style?: ViewStyle;
  /** false = caller shows <PhotoCredit> itself, e.g. under a small circle */
  creditInside?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const showPhoto = !!place.photo_url && !failed;

  return (
    <View style={[styles.art, style]}>
      {showPhoto ? (
        <>
          <Image
            source={{ uri: place.photo_url! }}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
            onError={() => setFailed(true)}
          />
          {creditInside && place.photo_author && (
            <Text style={styles.credit} numberOfLines={1}>
              Photo: {place.photo_author}
            </Text>
          )}
        </>
      ) : (
        <Text style={{ fontSize: emojiSize }}>{cuisineArt(place.cuisine).emoji}</Text>
      )}
    </View>
  );
}

/** Photographer credit for layouts where it can't sit on the photo. */
export function PhotoCredit({ place }: { place: Candidate }) {
  if (!place.photo_url || !place.photo_author) return null;
  return <Text style={[styles.attribution, { marginTop: 0 }]}>Photo: {place.photo_author}</Text>;
}

/** "★ 4.3 · 1,203 reviews" — nothing if there's no rating. */
export function Rating({ place }: { place: Candidate }) {
  if (place.rating == null) return null;
  const count = place.rating_count ? ` · ${place.rating_count.toLocaleString('en-MY')} reviews` : '';
  return (
    <Text style={styles.rating}>
      <Text style={{ color: colors.primary }}>★ </Text>
      {place.rating.toFixed(1)}
      {count}
    </Text>
  );
}

/**
 * Required whenever Google Places data is shown without a Google map.
 * Google asks for the text exactly as "Google Maps", unwrapped and
 * untranslated, 12–16sp, in white or grey, inside the same card.
 */
export function GoogleAttribution({ place }: { place: Candidate }) {
  if (place.source !== 'google') return null;
  return (
    <Text style={styles.attribution} numberOfLines={1} accessibilityLabel="Google Maps">
      Google Maps
    </Text>
  );
}

const styles = StyleSheet.create({
  art: {
    flex: 3,
    backgroundColor: colors.cardWarm,
    alignItems: 'center',
    justifyContent: 'center',
    borderBottomWidth: 3,
    borderBottomColor: colors.primary,
    overflow: 'hidden',
  },
  credit: {
    position: 'absolute',
    right: 8,
    bottom: 6,
    maxWidth: '80%',
    color: '#FFFFFF',
    fontSize: 11,
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  rating: { color: colors.ink, fontSize: 15, textAlign: 'center', marginTop: 10 },
  attribution: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '400',
    textAlign: 'center',
    marginTop: 12,
    opacity: 0.9,
  },
});
