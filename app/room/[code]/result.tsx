/** The winning restaurant, then on to the bill. */

import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import {
  getCandidates,
  getMembers,
  getRoom,
  getVotes,
  type Candidate,
} from '../../../src/services/rooms';
import { pickWinner } from '../../../src/lib/split';
import { GoogleAttribution, PhotoCredit, PlaceArt, Rating } from '../../../src/components/PlaceArt';
import { colors, radius, text } from '../../../src/lib/theme';

export default function Result() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const [winner, setWinnerState] = useState<Candidate | null>(null);
  const [likes, setLikes] = useState(0);
  const [total, setTotal] = useState(0);
  const [unanimous, setUnanimous] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      const [room, candidates, votes, members] = await Promise.all([
        getRoom(code),
        getCandidates(code),
        getVotes(code),
        getMembers(code),
      ]);

      const result = pickWinner(votes, members.length);
      const id = room?.winner_id ?? result?.candidateId;

      setWinnerState(candidates.find((c) => c.id === id) ?? null);
      setLikes(result?.likes ?? 0);
      setUnanimous(result?.unanimous ?? false);
      setTotal(members.length);
      setLoading(false);
    })();
  }, [code]);

  if (loading) {
    return (
      <View style={styles.centre}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (!winner) {
    return (
      <View style={styles.centre}>
        <Text style={text.heading}>Nobody liked anywhere</Text>
        <Text style={[text.muted, { textAlign: 'center' }]}>
          Start a new room with a wider distance or a different cuisine.
        </Text>
        <Pressable style={styles.primaryBtn} onPress={() => router.replace('/')}>
          <Text style={styles.primaryBtnText}>Start over</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.centre}>
      <PlaceArt place={winner} emojiSize={80} style={styles.art} creditInside={false} />
      <PhotoCredit place={winner} />
      <Text style={styles.kicker}>
        {unanimous ? "It's a match!" : 'Most votes'}
      </Text>
      <Text style={styles.name}>{winner.name}</Text>
      <Text style={text.muted}>
        {likes} of {total} wanted this
      </Text>
      <Rating place={winner} />
      {winner.address && (
        <Text style={[text.muted, { textAlign: 'center' }]} numberOfLines={2}>{winner.address}</Text>
      )}
      <GoogleAttribution place={winner} />

      <Pressable
        style={styles.primaryBtn}
        onPress={() => router.push(`/bill/${code}`)}
      >
        <Text style={styles.primaryBtnText}>Split the bill</Text>
      </Pressable>

      <Pressable onPress={() => router.replace('/')}>
        <Text style={[text.muted, { marginTop: 20 }]}>Back to start</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 10 },
  art: {
    flex: 0,
    width: 160,
    height: 160,
    borderRadius: 80,
    backgroundColor: colors.cardWarm,
    borderWidth: 3,
    borderColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  kicker: { ...text.heading, color: colors.primary, textTransform: 'uppercase', letterSpacing: 2 },
  name: { ...text.title, fontSize: 36, textAlign: 'center', marginVertical: 8 },
  primaryBtn: {
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    padding: 18,
    paddingHorizontal: 40,
    marginTop: 32,
  },
  primaryBtnText: { color: colors.primaryInk, fontSize: 17, fontWeight: '700' },
});
