/**
 * Host sets up the room: cuisine, location, distance.
 * Only the host picks the cuisine — five people picking five cuisines
 * has no sensible answer.
 */

import { useState } from 'react';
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
import { router } from 'expo-router';
import * as Location from 'expo-location';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ensureSignedIn } from '../src/lib/supabase';
import { createRoom } from '../src/services/rooms';
import { CUISINE_TAGS } from '../src/services/cuisines';
import { colors, radius, text } from '../src/lib/theme';

const CUISINES = Object.keys(CUISINE_TAGS);
const DISTANCES = [
  { label: '1 km', value: 1000 },
  { label: '3 km', value: 3000 },
  { label: '5 km', value: 5000 },
];

export default function CreateRoom() {
  const [cuisine, setCuisine] = useState<string | null>(null);
  const [radiusM, setRadiusM] = useState(3000);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [placeLabel, setPlaceLabel] = useState('');
  const [manual, setManual] = useState('');
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);

  async function useMyLocation() {
    setLocating(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Location is off', 'No problem — type a place below instead.');
        return;
      }

      // Permission isn't enough: the phone's own Location switch must be on too.
      if (!(await Location.hasServicesEnabledAsync())) {
        try {
          await Location.enableNetworkProviderAsync(); // Android "Turn on location?" popup
        } catch {
          Alert.alert(
            'Turn on location',
            'Switch on Location in your phone settings, or type a place below.'
          );
          return;
        }
      }

      // A recent cached position is instant. A fresh GPS fix can take ages indoors.
      const pos =
        (await Location.getLastKnownPositionAsync({ maxAge: 5 * 60 * 1000 })) ??
        (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));

      setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      setPlaceLabel('Your current location');
    } catch {
      Alert.alert("Couldn't get your location", 'Type a place below instead.');
    } finally {
      setLocating(false);
    }
  }

  /** Manual fallback: turn typed text into coordinates. Returns them, or null if not found. */
  async function useTypedPlace(): Promise<{ lat: number; lng: number } | null> {
    if (!manual.trim()) return null;
    try {
      const results = await Location.geocodeAsync(manual.trim());
      if (results.length === 0) {
        Alert.alert("Can't find that", 'Try a more specific place name.');
        return null;
      }
      const found = { lat: results[0].latitude, lng: results[0].longitude };
      setCoords(found);
      setPlaceLabel(manual.trim());
      return found;
    } catch {
      Alert.alert('Lookup failed', 'Check your connection and try again.');
      return null;
    }
  }

  async function handleCreate() {
    // UAT finding: a tester typed a place but never tapped "Find", so the
    // search used their old location. If the typed place hasn't been looked
    // up yet, look it up now instead.
    let where = coords;
    if (manual.trim() && manual.trim() !== placeLabel) {
      where = await useTypedPlace();
      if (!where) return; // the lookup already showed why
    }
    if (!where) {
      return Alert.alert('Where are you?', 'Use your location or type a place.');
    }

    setBusy(true);
    try {
      const userId = await ensureSignedIn();
      const nickname = (await AsyncStorage.getItem('nickname')) ?? 'Host';
      const { code, notice } = await createRoom({
        userId,
        nickname,
        cuisine,
        lat: where.lat,
        lng: where.lng,
        radiusM,
      });
      router.replace(`/room/${code}`);
      // Google didn't work, so the backup list is being used. Say why,
      // so a broken setup is noticed now and not on demo day.
      if (notice) Alert.alert('Using the backup list', notice);
    } catch (e: any) {
      Alert.alert("Couldn't create the room", e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Text style={styles.label}>Cuisine</Text>
      <Text style={[text.muted, { marginBottom: 10 }]}>
        You're the host, so you choose. Leave it blank for anything.
      </Text>

      <View style={styles.chips}>
        <Chip label="Anything" active={cuisine === null} onPress={() => setCuisine(null)} />
        {CUISINES.map((c) => (
          <Chip
            key={c}
            label={c}
            active={cuisine === c}
            onPress={() => setCuisine(c)}
          />
        ))}
      </View>

      <Text style={[styles.label, { marginTop: 28 }]}>Location</Text>
      <Pressable style={styles.ghostBtn} onPress={useMyLocation} disabled={locating}>
        {locating ? (
          <ActivityIndicator color={colors.primary} />
        ) : (
          <Text style={styles.ghostBtnText}>Use my current location</Text>
        )}
      </Pressable>

      <Text style={[text.muted, { marginVertical: 10 }]}>Or type a place</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TextInput
          style={[styles.input, { flex: 1, marginBottom: 0 }]}
          value={manual}
          onChangeText={setManual}
          placeholder="e.g. SS15 Subang Jaya"
          placeholderTextColor={colors.muted}
          onSubmitEditing={() => useTypedPlace()}
        />
        <Pressable style={styles.findBtn} onPress={() => useTypedPlace()}>
          <Text style={styles.ghostBtnText}>Find</Text>
        </Pressable>
      </View>

      {placeLabel ? (
        <Text style={[text.muted, { marginTop: 10 }]}>
          Searching near: <Text style={{ fontWeight: '700' }}>{placeLabel}</Text>
        </Text>
      ) : null}

      <Text style={[styles.label, { marginTop: 28 }]}>Distance</Text>
      <View style={styles.chips}>
        {DISTANCES.map((d) => (
          <Chip
            key={d.value}
            label={d.label}
            active={radiusM === d.value}
            onPress={() => setRadiusM(d.value)}
          />
        ))}
      </View>

      <Pressable
        style={[styles.primaryBtn, { marginTop: 32 }]}
        onPress={handleCreate}
        disabled={busy}
      >
        {busy ? (
          <ActivityIndicator color={colors.primaryInk} />
        ) : (
          <Text style={styles.primaryBtnText}>Find restaurants</Text>
        )}
      </Pressable>
    </ScrollView>
  );
}

function Chip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.chip, active && { backgroundColor: colors.primary, borderColor: colors.primary }]}
    >
      <Text style={[styles.chipText, active && { color: colors.primaryInk }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { padding: 24, paddingBottom: 48 },
  label: { ...text.heading },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.card,
    borderRadius: 999,
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  chipText: { color: colors.ink, fontWeight: '600' },
  input: {
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.card,
    borderRadius: radius.md,
    padding: 16,
    fontSize: 16,
    color: colors.ink,
  },
  findBtn: {
    borderWidth: 2,
    borderColor: colors.primary,
    borderRadius: radius.md,
    paddingHorizontal: 20,
    justifyContent: 'center',
  },
  ghostBtn: {
    borderWidth: 2,
    borderColor: colors.primary,
    borderRadius: radius.md,
    padding: 16,
    alignItems: 'center',
  },
  ghostBtnText: { color: colors.primary, fontSize: 16, fontWeight: '700' },
  primaryBtn: {
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    padding: 18,
    alignItems: 'center',
  },
  primaryBtnText: { color: colors.primaryInk, fontSize: 17, fontWeight: '700' },
});
