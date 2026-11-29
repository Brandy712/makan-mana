/**
 * App shell. Signs the device in anonymously before any screen loads,
 * because every query depends on having an auth.uid().
 */

import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ensureSignedIn } from '../src/lib/supabase';
import { colors, text } from '../src/lib/theme';

export default function RootLayout() {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    ensureSignedIn()
      .then(() => setReady(true))
      .catch((e) => setError(e.message));
  }, []);

  if (error) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: colors.bg }}>
        <Text style={text.heading}>Couldn't connect</Text>
        <Text style={[text.muted, { marginTop: 8 }]}>{error}</Text>
      </View>
    );
  }

  if (!ready) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.bg }}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return (
    <>
    {/* Light clock/battery icons, so they show on the black background */}
    <StatusBar style="light" />
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.bg },
        headerTintColor: colors.ink,
        headerTitleStyle: { fontWeight: '700' },
        contentStyle: { backgroundColor: colors.bg },
      }}
    >
      <Stack.Screen name="index" options={{ title: 'Makan Mana' }} />
      <Stack.Screen name="create" options={{ title: 'Create a room' }} />
      <Stack.Screen name="room/[code]/index" options={{ title: 'Lobby' }} />
      <Stack.Screen name="room/[code]/vote" options={{ title: 'Vote' }} />
      <Stack.Screen name="room/[code]/result" options={{ title: 'Result' }} />
      <Stack.Screen name="bill/[code]" options={{ title: 'Split the bill' }} />
      <Stack.Screen name="scan/[code]" options={{ title: 'Scan receipt' }} />
    </Stack>
    </>
  );
}
