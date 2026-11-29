/**
 * Lobby — shows the join code and who has arrived, live.
 * This screen is your demo opener: put the code on a slide and watch
 * names appear as the audience joins.
 */

import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import {
  getMembers,
  getRoom,
  setRoomStatus,
  subscribeToRoom,
  type Member,
  type Room,
} from '../../../src/services/rooms';
import { ensureSignedIn } from '../../../src/lib/supabase';
import { colors, radius, text } from '../../../src/lib/theme';

export default function Lobby() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const [room, setRoom] = useState<Room | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [userId, setUserId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const [r, m] = await Promise.all([getRoom(code), getMembers(code)]);
    setRoom(r);
    setMembers(m);

    // If the host starts voting, everyone else follows automatically.
    if (r?.status === 'voting') router.replace(`/room/${code}/vote`);
    if (r?.status === 'decided') router.replace(`/room/${code}/result`);
    if (r?.status === 'billing' || r?.status === 'settled') router.replace(`/bill/${code}`);
  }, [code]);

  useEffect(() => {
    ensureSignedIn().then(setUserId);
    refresh();
    return subscribeToRoom(code, refresh);
  }, [code, refresh]);

  const isHost = !!room && room.host_id === userId;

  async function share() {
    await Share.share({
      message: `Makan mana? Join my room with code ${code} in the Makan Mana app.`,
    });
  }

  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Text style={text.muted}>Share this code</Text>
      <Pressable onPress={share}>
        <Text style={styles.code}>{code}</Text>
      </Pressable>
      <Text style={[text.muted, { textAlign: 'center' }]}>Tap the code to share it</Text>

      <View style={styles.card}>
        <Text style={text.heading}>
          In the room ({members.length})
        </Text>
        {members.map((m) => (
          <View key={m.id} style={styles.row}>
            <View style={styles.dot} />
            <Text style={text.body}>{m.nickname}</Text>
            {m.user_id === room?.host_id && <Text style={styles.hostTag}>host</Text>}
          </View>
        ))}
        {members.length < 2 && (
          <Text style={[text.muted, { marginTop: 12 }]}>
            Waiting for friends to join…
          </Text>
        )}
      </View>

      {isHost ? (
        <Pressable
          style={styles.primaryBtn}
          onPress={() => setRoomStatus(code, 'voting')}
        >
          <Text style={styles.primaryBtnText}>Start voting</Text>
        </Pressable>
      ) : (
        <Text style={[text.muted, { textAlign: 'center', marginTop: 24 }]}>
          Waiting for the host to start…
        </Text>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { padding: 24 },
  code: {
    ...text.title,
    fontSize: 52,
    letterSpacing: 10,
    textAlign: 'center',
    color: colors.primary,
    marginVertical: 8,
  },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 20,
    marginTop: 32,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary },
  hostTag: {
    ...text.muted,
    fontSize: 12,
    backgroundColor: colors.bg,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  primaryBtn: {
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    padding: 18,
    alignItems: 'center',
    marginTop: 32,
  },
  primaryBtnText: { color: colors.primaryInk, fontSize: 17, fontWeight: '700' },
});
