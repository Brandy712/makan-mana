/**
 * Voting — one restaurant card at a time, yes or no.
 *
 * Deliberately buttons, not swipe gestures. Buttons work on every
 * device, cannot mis-fire during a live demo, and are code you can
 * explain in one sentence. Swipe is a polish item if the core flow is
 * already solid.
 */

import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import {
  castVote,
  getCandidates,
  getMembers,
  getRoom,
  getVotes,
  setWinner,
  subscribeToRoom,
  type Candidate,
} from '../../../src/services/rooms';
import { pickWinner } from '../../../src/lib/split';
import { cuisineArt } from '../../../src/lib/cuisineArt';
import { GoogleAttribution, PlaceArt, Rating } from '../../../src/components/PlaceArt';
import { ensureSignedIn } from '../../../src/lib/supabase';
import { colors, radius, text } from '../../../src/lib/theme';

export default function Vote() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [index, setIndex] = useState(0);
  const [userId, setUserId] = useState<string | null>(null);
  const [memberCount, setMemberCount] = useState(1);
  const [loading, setLoading] = useState(true);

  const checkForWinner = useCallback(async () => {
    const room = await getRoom(code);
    if (room?.status === 'decided') {
      router.replace(`/room/${code}/result`);
    }
  }, [code]);

  useEffect(() => {
    (async () => {
      setUserId(await ensureSignedIn());
      const [list, members] = await Promise.all([getCandidates(code), getMembers(code)]);
      setCandidates(list);
      setMemberCount(members.length);
      setLoading(false);
    })();
    return subscribeToRoom(code, checkForWinner);
  }, [code, checkForWinner]);

  async function vote(liked: boolean) {
    const current = candidates[index];
    if (!current || !userId) return;

    await castVote(code, current.id, userId, liked);

    // A unanimous like ends the round immediately — that's the
    // "It's a match!" moment.
    if (liked) {
      const [votes, members] = await Promise.all([getVotes(code), getMembers(code)]);
      const winner = pickWinner(votes, members.length);
      if (winner?.unanimous) {
        await setWinner(code, winner.candidateId);
        return router.replace(`/room/${code}/result`);
      }
    }

    if (index + 1 >= candidates.length) {
      await finish();
    } else {
      setIndex(index + 1);
    }
  }

  /** Out of cards: fall back to whatever got the most likes. */
  async function finish() {
    const [votes, members] = await Promise.all([getVotes(code), getMembers(code)]);
    const winner = pickWinner(votes, members.length);
    if (winner) await setWinner(code, winner.candidateId);
    router.replace(`/room/${code}/result`);
  }

  if (loading) {
    return (
      <View style={styles.centre}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  const current = candidates[index];
  if (!current) {
    return (
      <View style={styles.centre}>
        <Text style={text.heading}>No places left</Text>
        <Pressable style={styles.primaryBtn} onPress={finish}>
          <Text style={styles.primaryBtnText}>See the result</Text>
        </Pressable>
      </View>
    );
  }

  const art = cuisineArt(current.cuisine);

  return (
    <View style={styles.screen}>
      <Text style={text.muted}>
        {index + 1} of {candidates.length} · {memberCount} voting
      </Text>

      <View style={styles.card}>
        <PlaceArt place={current} />
        <View style={styles.info}>
          <Text style={styles.name} numberOfLines={2}>{current.name}</Text>
          <Text style={styles.cuisine}>{art.label}</Text>
          <Rating place={current} />
          {current.address && (
            <Text style={styles.address} numberOfLines={1}>{current.address}</Text>
          )}
          <GoogleAttribution place={current} />
        </View>
      </View>

      <View style={styles.actions}>
        <Pressable style={[styles.voteBtn, styles.noBtn]} onPress={() => vote(false)}>
          <Text style={[styles.voteText, { color: colors.ink }]}>No</Text>
        </Pressable>
        <Pressable style={[styles.voteBtn, styles.yesBtn]} onPress={() => vote(true)}>
          <Text style={[styles.voteText, { color: colors.primaryInk }]}>Yes</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 24 },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 },
  card: {
    flex: 1,
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    marginVertical: 20,
    overflow: 'hidden',
  },
  info: { flex: 2, padding: 20, justifyContent: 'center' },
  address: { ...text.muted, textAlign: 'center', marginTop: 6 },
  name: { ...text.title, fontSize: 28, textAlign: 'center' },
  cuisine: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
    marginTop: 10,
    textTransform: 'uppercase',
    letterSpacing: 2,
  },
  actions: { flexDirection: 'row', gap: 14 },
  voteBtn: {
    flex: 1,
    borderWidth: 2,
    borderRadius: radius.md,
    padding: 20,
    alignItems: 'center',
  },
  noBtn: { borderColor: colors.line, backgroundColor: colors.card },
  yesBtn: { borderColor: colors.primary, backgroundColor: colors.primary },
  voteText: { fontSize: 18, fontWeight: '800' },
  primaryBtn: {
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    padding: 18,
    paddingHorizontal: 32,
  },
  primaryBtnText: { color: colors.primaryInk, fontSize: 17, fontWeight: '700' },
});
