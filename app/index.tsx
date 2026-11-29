/**
 * Home — create a room, or join one with a code.
 * Also lists bills you haven't settled yet, so you can close the app
 * after dinner and come back later to see what you owe.
 */

import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ensureSignedIn } from '../src/lib/supabase';
import { getRoom, joinRoom } from '../src/services/rooms';
import { getMyOpenBills, type OpenBill } from '../src/services/bills';
import { colors, radius, text } from '../src/lib/theme';

export default function Home() {
  const [nickname, setNickname] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [bills, setBills] = useState<OpenBill[]>([]);

  useEffect(() => {
    AsyncStorage.getItem('nickname').then((n) => n && setNickname(n));
  }, []);

  // Re-check every time you come back to this screen
  useFocusEffect(
    useCallback(() => {
      ensureSignedIn()
        .then(getMyOpenBills)
        .then(setBills)
        .catch(() => {}); // the rest of the screen still works offline
    }, [])
  );

  async function handleCreate() {
    if (!nickname.trim()) return Alert.alert('Your name?', 'Enter a name first.');
    await AsyncStorage.setItem('nickname', nickname.trim());
    router.push('/create');
  }

  async function handleJoin() {
    if (!nickname.trim()) return Alert.alert('Your name?', 'Enter a name first.');
    if (code.trim().length !== 6) {
      return Alert.alert('Check the code', 'Join codes are 6 characters.');
    }

    setBusy(true);
    try {
      const userId = await ensureSignedIn();
      const roomCode = code.trim().toUpperCase();
      await AsyncStorage.setItem('nickname', nickname.trim());

      // Already eaten? Go straight to the bill. If this phone isn't in
      // the room (e.g. after reinstalling), the bill screen asks which
      // person you are instead of adding you as a new, extra person.
      const room = await getRoom(roomCode);
      if (room && (room.status === 'billing' || room.status === 'settled')) {
        router.push(`/bill/${roomCode}`);
        return;
      }

      await joinRoom(roomCode, userId, nickname.trim());
      router.push(`/room/${roomCode}`);
    } catch (e: any) {
      Alert.alert("Couldn't join", e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      {bills.map((b) => (
        <Pressable key={b.code} style={styles.billCard} onPress={() => router.push(`/bill/${b.code}`)}>
          <View style={{ flex: 1 }}>
            <Text style={text.muted}>{b.place ?? `Bill ${b.code}`}</Text>
            <Text style={[text.body, { fontWeight: '700', marginTop: 2 }]}>
              {b.role === 'payer'
                ? `${b.waitingOn} ${b.waitingOn === 1 ? 'person owes' : 'people owe'} you RM ${b.amount.toFixed(2)}`
                : b.payerName
                  ? `You owe ${b.payerName} RM ${b.amount.toFixed(2)}`
                  : `Your share: RM ${b.amount.toFixed(2)}`}
            </Text>
            {b.myStatus === 'claimed' && (
              <Text style={[text.muted, { marginTop: 2 }]}>Waiting for {b.payerName} to confirm</Text>
            )}
          </View>
          <Text style={styles.billGo}>{b.role === 'payer' ? 'View' : b.myStatus === 'claimed' ? 'View' : 'Pay'} ›</Text>
        </Pressable>
      ))}

      <Text style={styles.brand}>
        Makan{'\n'}
        <Text style={{ color: colors.primary }}>Mana?</Text>
      </Text>
      <Text style={[text.muted, { marginBottom: 32 }]}>
        Decide where to eat together, then split the bill fairly.
      </Text>

      <Text style={styles.label}>Your name</Text>
      <TextInput
        style={styles.input}
        value={nickname}
        onChangeText={setNickname}
        placeholder="e.g. Hui Min"
        placeholderTextColor={colors.muted}
        autoCapitalize="words"
        maxLength={20}
      />

      <Pressable style={styles.primaryBtn} onPress={handleCreate} disabled={busy}>
        <Text style={styles.primaryBtnText}>Create a room</Text>
      </Pressable>

      <View style={styles.divider}>
        <View style={styles.rule} />
        <Text style={text.muted}>or join one</Text>
        <View style={styles.rule} />
      </View>

      <TextInput
        style={[styles.input, styles.codeInput]}
        value={code}
        onChangeText={(t) => setCode(t.toUpperCase())}
        placeholder="ABC123"
        placeholderTextColor={colors.faint}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={6}
      />

      <Pressable style={styles.ghostBtn} onPress={handleJoin} disabled={busy}>
        {busy ? (
          <ActivityIndicator color={colors.primary} />
        ) : (
          <Text style={styles.ghostBtnText}>Join room</Text>
        )}
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flexGrow: 1, padding: 24, justifyContent: 'center' },
  billCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.cardWarm,
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: radius.md,
    padding: 16,
    marginBottom: 12,
  },
  billGo: { color: colors.primary, fontWeight: '800', fontSize: 16, marginLeft: 12 },
  brand: { ...text.title, fontSize: 44, lineHeight: 48, marginBottom: 8 },
  label: { ...text.muted, marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.card,
    borderRadius: radius.md,
    padding: 16,
    fontSize: 16,
    color: colors.ink,
    marginBottom: 16,
  },
  codeInput: { textAlign: 'center', fontSize: 28, letterSpacing: 8, fontWeight: '700' },
  primaryBtn: {
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    padding: 18,
    alignItems: 'center',
  },
  primaryBtnText: { color: colors.primaryInk, fontSize: 17, fontWeight: '700' },
  ghostBtn: {
    borderWidth: 2,
    borderColor: colors.primary,
    borderRadius: radius.md,
    padding: 16,
    alignItems: 'center',
  },
  ghostBtnText: { color: colors.primary, fontSize: 17, fontWeight: '700' },
  divider: { flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 24 },
  rule: { flex: 1, height: 1, backgroundColor: colors.line },
});
