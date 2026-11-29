/**
 * Scan the receipt → check what was read → add it to the bill.
 *
 * OCR on a faded thermal receipt is never perfect, so nothing is saved
 * until someone has looked at the items. The screen shows whether our
 * total matches the receipt's, which is the quickest way to spot a
 * misread line.
 */

import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { applyReceipt, scanReceipt } from '../../src/services/bills';
import { getBillItems } from '../../src/services/rooms';
import { colors, radius, text } from '../../src/lib/theme';

type Row = { key: string; label: string; amount: string };

const money = (s: string) => {
  const n = parseFloat(s.replace(',', '.'));
  return isNaN(n) ? 0 : n;
};
const rm = (n: number) => `RM ${n.toFixed(2)}`;

export default function Scan() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const [phase, setPhase] = useState<'pick' | 'reading' | 'review'>('pick');
  const [rows, setRows] = useState<Row[]>([]);
  const [include, setInclude] = useState(false);
  const [service, setService] = useState('0.00');
  const [sst, setSst] = useState('0.00');
  const [adjust, setAdjust] = useState('0.00');
  const [total, setTotal] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  async function pick(source: 'camera' | 'gallery') {
    let result: ImagePicker.ImagePickerResult;
    if (source === 'camera') {
      const { granted } = await ImagePicker.requestCameraPermissionsAsync();
      if (!granted) return Alert.alert('Camera needed', 'Allow camera access to scan the receipt.');
      result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 });
    } else {
      result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    }
    if (result.canceled) return;

    setPhase('reading');
    try {
      const r = await scanReceipt(result.assets[0].uri);
      setRows(
        r.items.map((i, n) => ({
          key: `r${n}`,
          label: i.qty > 1 ? `${i.label} ×${i.qty}` : i.label,
          amount: i.amount.toFixed(2),
        }))
      );
      setInclude(r.pricesIncludeCharges);
      setService(r.serviceCharge.toFixed(2));
      setSst(r.sst.toFixed(2));
      setAdjust((r.rounding + r.discount).toFixed(2));
      setTotal(r.total === null ? '' : r.total.toFixed(2));
      setWarnings(r.warnings);
      setPhase('review');
    } catch (e: any) {
      setPhase('pick');
      Alert.alert("Couldn't read that receipt", e.message);
    }
  }

  const itemsSum = useMemo(() => rows.reduce((a, r) => a + money(r.amount), 0), [rows]);
  const ourTotal = itemsSum + (include ? 0 : money(service) + money(sst)) + money(adjust);
  const receiptTotal = total.trim() ? money(total) : null;
  const matches = receiptTotal !== null && Math.abs(ourTotal - receiptTotal) <= 0.05;

  function update(key: string, field: 'label' | 'amount', value: string) {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, [field]: value } : r)));
  }

  async function save() {
    const items = rows
      .map((r) => ({ label: r.label.trim(), amount: Math.round(money(r.amount) * 100) / 100 }))
      .filter((i) => i.label && i.amount > 0);
    if (items.length === 0) return Alert.alert('No items', 'Add at least one item with a price.');

    const existing = await getBillItems(code);
    const go = async (replace: boolean) => {
      setSaving(true);
      try {
        await applyReceipt(
          code,
          {
            items,
            pricesIncludeCharges: include,
            serviceCharge: include ? 0 : money(service),
            sst: include ? 0 : money(sst),
            adjustments: money(adjust),
            total: receiptTotal,
          },
          replace
        );
        router.back();
      } catch (e: any) {
        Alert.alert("Couldn't save", e.message);
      } finally {
        setSaving(false);
      }
    };

    if (existing.length === 0) return go(false);
    Alert.alert(
      'There are already items on this bill',
      `Replace the ${existing.length} item(s) already there, or add these to them?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Add', onPress: () => go(false) },
        { text: 'Replace', style: 'destructive', onPress: () => go(true) },
      ]
    );
  }

  /* ---------------------------------------------------------- pick */
  if (phase === 'pick') {
    return (
      <View style={styles.centre}>
        <Text style={styles.big}>🧾</Text>
        <Text style={text.heading}>Scan the receipt</Text>
        <Text style={[text.muted, styles.tip]}>
          Lay it flat in good light and get the whole receipt in, from the first item down to the total.
        </Text>
        <Pressable style={[styles.primaryBtn, styles.wide]} onPress={() => pick('camera')}>
          <Text style={styles.primaryBtnText}>Take a photo</Text>
        </Pressable>
        <Pressable style={[styles.ghostBtn, styles.wide]} onPress={() => pick('gallery')}>
          <Text style={styles.ghostBtnText}>Choose from gallery</Text>
        </Pressable>
        <Pressable onPress={() => router.back()} style={{ marginTop: 20 }}>
          <Text style={text.muted}>Type the items in instead</Text>
        </Pressable>
      </View>
    );
  }

  if (phase === 'reading') {
    return (
      <View style={styles.centre}>
        <ActivityIndicator color={colors.primary} size="large" />
        <Text style={[text.muted, { marginTop: 16 }]}>Reading your receipt…</Text>
      </View>
    );
  }

  /* -------------------------------------------------------- review */
  return (
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      <Text style={text.heading}>Check the items</Text>
      <Text style={[text.muted, { marginTop: 4 }]}>
        Fix anything that was misread. Everyone taps what they had on the next screen.
      </Text>

      {warnings.map((w) => (
        <View key={w} style={styles.warning}>
          <Text style={styles.warningText}>{w}</Text>
        </View>
      ))}

      <View style={styles.card}>
        {rows.map((r) => (
          <View key={r.key} style={styles.row}>
            <TextInput
              style={[styles.input, { flex: 1 }]}
              value={r.label}
              onChangeText={(v) => update(r.key, 'label', v)}
              placeholder="Item"
              placeholderTextColor={colors.faint}
            />
            <TextInput
              style={[styles.input, styles.price]}
              value={r.amount}
              onChangeText={(v) => update(r.key, 'amount', v)}
              keyboardType="decimal-pad"
              placeholder="0.00"
              placeholderTextColor={colors.faint}
            />
            <Pressable
              onPress={() => setRows((prev) => prev.filter((x) => x.key !== r.key))}
              hitSlop={10}
              style={styles.remove}
            >
              <Text style={{ color: colors.muted, fontSize: 18 }}>✕</Text>
            </Pressable>
          </View>
        ))}
        <Pressable
          onPress={() =>
            setRows((prev) => [...prev, { key: `n${Date.now()}`, label: '', amount: '' }])
          }
        >
          <Text style={styles.link}>+ Add a missing item</Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        <View style={styles.switchRow}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={text.body}>Prices already include SST & service charge</Text>
            <Text style={[text.muted, { marginTop: 2 }]}>
              {include ? 'Nobody pays extra on top of the item prices.' : 'Charges below are shared out on top.'}
            </Text>
          </View>
          <Switch
            value={include}
            onValueChange={setInclude}
            trackColor={{ true: colors.primary, false: colors.line }}
            thumbColor={colors.ink}
          />
        </View>

        {!include && (
          <>
            <ChargeRow label="Service charge" value={service} onChange={setService} />
            <ChargeRow label="SST" value={sst} onChange={setSst} />
          </>
        )}
        <ChargeRow label="Rounding / discount" value={adjust} onChange={setAdjust} />
        <ChargeRow label="Receipt total" value={total} onChange={setTotal} />
      </View>

      <View style={[styles.check, matches ? styles.checkOk : styles.checkOff]}>
        <Text style={[text.body, { fontWeight: '700' }]}>
          {matches ? '✓ Adds up to the receipt' : receiptTotal === null ? 'Enter the receipt total to check' : "⚠ Doesn't add up yet"}
        </Text>
        <Text style={text.muted}>
          Items {rm(itemsSum)} → bill {rm(ourTotal)}
          {receiptTotal !== null ? ` · receipt ${rm(receiptTotal)}` : ''}
        </Text>
      </View>

      <Pressable style={styles.primaryBtn} onPress={save} disabled={saving}>
        {saving ? (
          <ActivityIndicator color={colors.primaryInk} />
        ) : (
          <Text style={styles.primaryBtnText}>Add to bill</Text>
        )}
      </Pressable>
      <Pressable onPress={() => setPhase('pick')} style={{ alignItems: 'center', marginTop: 16 }}>
        <Text style={text.muted}>Scan again</Text>
      </Pressable>
    </ScrollView>
  );
}

function ChargeRow(props: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <View style={styles.chargeRow}>
      <Text style={[text.body, { flex: 1 }]}>{props.label}</Text>
      <TextInput
        style={[styles.input, styles.price]}
        value={props.value}
        onChangeText={props.onChange}
        keyboardType="numbers-and-punctuation"
        placeholder="0.00"
        placeholderTextColor={colors.faint}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { padding: 24, paddingBottom: 48 },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  big: { fontSize: 64, marginBottom: 12 },
  tip: { textAlign: 'center', marginTop: 8, marginBottom: 28 },
  wide: { alignSelf: 'stretch', marginTop: 12 },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 16,
    marginTop: 20,
    gap: 10,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: {
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.bg,
    borderRadius: radius.sm,
    paddingVertical: 10,
    paddingHorizontal: 12,
    fontSize: 16,
    color: colors.ink,
  },
  price: { width: 92, textAlign: 'right' },
  remove: { width: 24, alignItems: 'center' },
  link: { color: colors.primary, fontWeight: '700', paddingVertical: 6 },
  switchRow: { flexDirection: 'row', alignItems: 'center', paddingBottom: 6 },
  chargeRow: { flexDirection: 'row', alignItems: 'center' },
  warning: {
    backgroundColor: colors.dangerBg,
    borderRadius: radius.md,
    padding: 14,
    marginTop: 16,
  },
  warningText: { color: colors.danger, fontWeight: '600' },
  check: { borderRadius: radius.md, padding: 14, marginTop: 20, borderWidth: 1, gap: 4 },
  checkOk: { borderColor: colors.primary, backgroundColor: colors.cardWarm },
  checkOff: { borderColor: colors.line, backgroundColor: colors.card },
  primaryBtn: {
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    padding: 16,
    alignItems: 'center',
    marginTop: 20,
  },
  primaryBtnText: { color: colors.primaryInk, fontSize: 16, fontWeight: '700' },
  ghostBtn: {
    borderWidth: 2,
    borderColor: colors.primary,
    borderRadius: radius.md,
    padding: 14,
    alignItems: 'center',
  },
  ghostBtnText: { color: colors.primary, fontSize: 16, fontWeight: '700' },
});
