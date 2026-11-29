/**
 * Bill splitting.
 *
 *   1. Scan the receipt (or type items in).
 *   2. Everyone taps the items they had, on their own phone.
 *   3. The payer uploads their DuitNow QR.
 *   4. Each person taps "I've paid"; the payer confirms the money arrived.
 *   5. When everyone is confirmed, the bill closes.
 *
 * The bill stays open (and shows on everyone's home screen) until step 5,
 * so people can leave the app and come back to see what they owe.
 *
 * All arithmetic lives in src/lib/split.ts (unit tested). This screen
 * only collects taps and shows the result.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import * as Linking from 'expo-linking';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  addBillItem,
  deleteBillItem,
  getBillItems,
  getMembers,
  getRoom,
  joinRoom,
  uploadPaymentQr,
  type Member,
  type Room,
} from '../../src/services/rooms';
import {
  claimPaid,
  claimSeat,
  closeBill,
  confirmPaid,
  setCharges,
  splitFor,
  subscribeToBill,
  toggleEater,
} from '../../src/services/bills';
import { ensureSignedIn } from '../../src/lib/supabase';
import { type BillItem } from '../../src/lib/split';
import { colors, radius, text } from '../../src/lib/theme';
import { ChargeSwitch } from '../../src/components/ChargeSwitch';

const rm = (n: number) => `RM ${n.toFixed(2)}`;

export default function Bill() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const [userId, setUserId] = useState<string | null>(null);
  const [room, setRoom] = useState<Room | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [items, setItems] = useState<BillItem[]>([]);
  const [loaded, setLoaded] = useState(false);

  // Whose items a tap assigns. Defaults to you; pick a friend to assign
  // for someone who doesn't have the app.
  const [tappingFor, setTappingFor] = useState<string | null>(null);
  const [showManual, setShowManual] = useState(false);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const [r, m, i] = await Promise.all([getRoom(code), getMembers(code), getBillItems(code)]);
    setRoom(r);
    setMembers(m);
    setItems(i);
    setLoaded(true);
  }, [code]);

  useEffect(() => {
    ensureSignedIn().then(setUserId);
    return subscribeToBill(code, refresh);
  }, [code, refresh]);

  // Reload when coming back from the scan screen or from the home screen
  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh])
  );

  const split = useMemo(() => splitFor(room, members, items), [room, members, items]);

  const me = members.find((m) => m.user_id === userId) ?? null;
  const payer = members.find((m) => m.user_id === room?.payer_id) ?? null;
  const iAmPayer = !!me && me.id === payer?.id;
  const settled = room?.status === 'settled';
  const target = tappingFor ?? me?.id ?? null;

  const nameOf = (id: string) => members.find((m) => m.id === id)?.nickname ?? '?';
  const owedBy = (memberId: string) =>
    split.shares.find((s) => s.memberId === memberId)?.total ?? 0;

  /* ---------------------------------------------------------- actions */

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    try {
      await action();
      await refresh();
    } catch (e: any) {
      Alert.alert('Something went wrong', e.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleTap(item: BillItem) {
    if (!target || settled) return;
    // Show the tick straight away; the live update confirms it.
    setItems((prev) =>
      prev.map((i) =>
        i.id !== item.id
          ? i
          : {
              ...i,
              eaterIds: i.eaterIds.includes(target)
                ? i.eaterIds.filter((x) => x !== target)
                : [...i.eaterIds, target],
            }
      )
    );
    try {
      await toggleEater(item.id, target);
    } catch (e: any) {
      Alert.alert("Couldn't update", e.message);
      refresh();
    }
  }

  function handleLongPress(item: BillItem) {
    if (settled) return;
    Alert.alert(item.label, 'Remove this item from the bill?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => run(() => deleteBillItem(item.id)) },
    ]);
  }

  // Charges can't change once anyone has paid: their amount would change
  // after they'd already sent the money. The database enforces this too.
  const chargesLocked = settled || members.some((m) => m.paid_status !== 'unpaid');

  async function handleCharge(which: 'service' | 'sst', on: boolean) {
    if (!room || chargesLocked) return;
    const addService = which === 'service' ? on : room.charge_service;
    const addSst = which === 'sst' ? on : room.charge_sst;
    // Show it straight away; the live update confirms it on every phone.
    setRoom({ ...room, charge_service: addService, charge_sst: addSst });
    try {
      await setCharges(code, addService, addSst);
    } catch (e: any) {
      Alert.alert("Couldn't change that", e.message);
      refresh();
    }
  }

  async function handleUploadQr() {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
    if (result.canceled) return;
    run(() => uploadPaymentQr(code, result.assets[0].uri));
  }

  async function handleConfirm(member: Member, paid: boolean) {
    await run(async () => {
      await confirmPaid(member.id, paid);
      if (!paid) return;

      // Was that the last person? Then close the bill.
      const stillOwing = members.filter(
        (m) =>
          m.id !== payer?.id &&
          m.id !== member.id &&
          m.paid_status !== 'confirmed' &&
          owedBy(m.id) > 0
      );
      if (stillOwing.length === 0) {
        await closeBill(code);
        Alert.alert('All settled 🎉', 'Everyone has paid you back. The bill is closed.');
      }
    });
  }

  function handleClose() {
    Alert.alert('Close the bill?', "It'll disappear from everyone's home screen.", [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Close bill', style: 'destructive', onPress: () => run(() => closeBill(code)) },
    ]);
  }

  async function shareBill() {
    const link = Linking.createURL(`/bill/${code}`);
    await Share.share({
      message: `Here's our bill on Makan Mana. Open the app and join with code ${code} to see what you owe, or tap: ${link}`,
    });
  }

  /* ---------------------------------------------------------- render */

  if (!loaded || !userId) {
    return (
      <View style={styles.centre}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (!room) {
    return (
      <View style={styles.centre}>
        <Text style={text.heading}>Bill not found</Text>
        <Text style={[text.muted, { textAlign: 'center', marginTop: 8 }]}>
          It may have expired. Check the code with whoever paid.
        </Text>
      </View>
    );
  }

  // Opened from a link or code but this phone isn't in the room, e.g.
  // after reinstalling the app. Let them take back their seat.
  if (!me) {
    return <SeatPicker code={code} room={room} members={members} onDone={refresh} />;
  }

  return (
    <ScrollView contentContainerStyle={styles.screen}>
      {settled && (
        <View style={[styles.banner, { borderColor: colors.primary }]}>
          <Text style={[text.heading, { color: colors.primary }]}>All settled 🎉</Text>
          <Text style={text.muted}>Everyone has paid. This bill is closed.</Text>
        </View>
      )}

      {/* -------------------------------------------------------- items */}
      {items.length === 0 && !settled ? (
        <View style={styles.emptyCard}>
          <Text style={styles.big}>🧾</Text>
          <Text style={text.heading}>Add the bill</Text>
          <Text style={[text.muted, { textAlign: 'center', marginVertical: 8 }]}>
            Scan the receipt and the items appear here. Then everyone just taps what they had.
          </Text>
          <Pressable style={[styles.primaryBtn, styles.wide]} onPress={() => router.push(`/scan/${code}`)}>
            <Text style={styles.primaryBtnText}>Scan receipt</Text>
          </Pressable>
          <Pressable onPress={() => setShowManual((v) => !v)} style={{ marginTop: 14 }}>
            <Text style={styles.link}>or type the items in</Text>
          </Pressable>
        </View>
      ) : (
        <>
          <Text style={text.heading}>{settled ? 'The bill' : 'Tap what you had'}</Text>
          {!settled && (
            <>
              <Text style={[text.muted, { marginTop: 4 }]}>
                Shared something? Everyone who had it taps it, and it's split between you.
              </Text>
              <Text style={[styles.label, { marginTop: 14 }]}>Tapping for</Text>
              <View style={styles.chips}>
                {members.map((m) => {
                  const on = m.id === target;
                  return (
                    <Pressable
                      key={m.id}
                      onPress={() => setTappingFor(m.id === me.id ? null : m.id)}
                      style={[styles.chip, on && styles.chipOn]}
                    >
                      <Text style={[styles.chipText, on && { color: colors.primaryInk }]}>
                        {m.id === me.id ? 'Me' : m.nickname}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </>
          )}

          <View style={styles.card}>
            {items.map((item) => {
              const ticked = !!target && item.eaterIds.includes(target);
              return (
                <Pressable
                  key={item.id}
                  onPress={() => handleTap(item)}
                  onLongPress={() => handleLongPress(item)}
                  style={styles.itemRow}
                >
                  {!settled && (
                    <View style={[styles.tick, ticked && styles.tickOn]}>
                      {ticked && <Text style={styles.tickMark}>✓</Text>}
                    </View>
                  )}
                  <View style={{ flex: 1 }}>
                    <Text style={text.body}>{item.label}</Text>
                    <Text style={[text.muted, item.eaterIds.length === 0 && { color: colors.danger }]}>
                      {item.eaterIds.length === 0
                        ? 'Nobody yet'
                        : item.eaterIds.map(nameOf).join(', ')}
                    </Text>
                  </View>
                  <Text style={styles.money}>{rm(item.amount)}</Text>
                </Pressable>
              );
            })}
            {!settled && (
              <View style={styles.cardFooter}>
                <Pressable onPress={() => router.push(`/scan/${code}`)}>
                  <Text style={styles.link}>Scan receipt</Text>
                </Pressable>
                <Pressable onPress={() => setShowManual((v) => !v)}>
                  <Text style={styles.link}>+ Add item</Text>
                </Pressable>
              </View>
            )}
          </View>
          {!settled && (
            <Text style={[text.muted, { marginTop: 8, fontSize: 12 }]}>Long-press an item to remove it</Text>
          )}
        </>
      )}

      {showManual && !settled && (
        <ManualItem code={code} members={members} defaultEater={me.id} onAdded={refresh} />
      )}

      {split.unassigned.length > 0 && !settled && (
        <View style={styles.warning}>
          <Text style={{ color: colors.danger, fontWeight: '700' }}>
            {split.unassigned.length} item(s) still need someone to tap them
          </Text>
        </View>
      )}

      {/* ------------------------------------------------------- totals */}
      {items.length > 0 && (
        <View style={styles.card}>
          <Text style={text.heading}>Everyone pays</Text>
          {split.shares.map((s) => {
            const m = members.find((x) => x.id === s.memberId);
            return (
              <View key={s.memberId} style={styles.itemRow}>
                <Text style={[text.body, s.memberId === me.id && { color: colors.primary, fontWeight: '700' }]}>
                  {s.memberId === me.id ? `${nameOf(s.memberId)} (you)` : nameOf(s.memberId)}
                  {m && m.id === payer?.id ? ' · paid' : ''}
                </Text>
                <Text style={styles.money}>{rm(s.total)}</Text>
              </View>
            );
          })}

          <View style={styles.rule} />
          <SummaryRow label="Items" value={split.subtotal} />
          <ChargeSwitch
            label={room.service_amount != null ? 'Add service charge (from receipt)' : `Add service charge (${room.service_pct}%)`}
            hint={room.charge_service ? rm(split.service) : 'Off: already in the prices or not charged'}
            value={room.charge_service}
            onChange={(on) => handleCharge('service', on)}
            disabled={chargesLocked}
          />
          <ChargeSwitch
            label={room.sst_amount != null ? 'Add SST (from receipt)' : `Add SST (${room.tax_pct}%)`}
            hint={room.charge_sst ? rm(split.tax) : 'Off: already in the prices or not charged'}
            value={room.charge_sst}
            onChange={(on) => handleCharge('sst', on)}
            disabled={chargesLocked}
          />
          {chargesLocked && !settled && (
            <Text style={[text.muted, { fontSize: 12 }]}>Locked because someone has already paid.</Text>
          )}
          {split.rounding !== 0 && <SummaryRow label="Rounding / discount" value={split.rounding} />}
          <View style={styles.itemRow}>
            <Text style={text.heading}>Total</Text>
            <Text style={[styles.money, { fontSize: 20 }]}>{rm(split.grandTotal)}</Text>
          </View>
        </View>
      )}

      {/* ------------------------------------------------------ payment */}
      {items.length > 0 && (
        <View style={styles.card}>
          <Text style={text.heading}>Paying back</Text>

          {!payer && (
            <>
              <Text style={[text.muted, { marginVertical: 10 }]}>
                Whoever paid: upload your DuitNow QR so everyone can pay you back.
              </Text>
              <Pressable style={styles.ghostBtn} onPress={handleUploadQr} disabled={busy}>
                {busy ? <ActivityIndicator color={colors.primary} /> : <Text style={styles.ghostBtnText}>I paid · upload my QR</Text>}
              </Pressable>
            </>
          )}

          {payer && !iAmPayer && (
            <YouOwe
              amount={owedBy(me.id)}
              payerName={payer.nickname}
              qrUrl={room.qr_url}
              status={me.paid_status}
              busy={busy}
              onPaid={() => run(() => claimPaid(code))}
            />
          )}

          {payer && iAmPayer && (
            <>
              {room.qr_url && (
                <>
                  <Text style={[text.muted, { marginTop: 6 }]}>Your QR (this is what everyone sees)</Text>
                  <QrImage uri={room.qr_url} />
                  {!settled && (
                    <Pressable onPress={handleUploadQr} disabled={busy} style={{ alignItems: 'center', marginBottom: 8 }}>
                      <Text style={styles.link}>Change QR</Text>
                    </Pressable>
                  )}
                </>
              )}
              <Text style={[text.muted, { marginTop: 6, marginBottom: 4 }]}>
                Confirm each person once the money's in your account.
              </Text>
              {members
                .filter((m) => m.id !== me.id)
                .map((m) => (
                  <PayerRow
                    key={m.id}
                    member={m}
                    amount={owedBy(m.id)}
                    busy={busy || settled}
                    onConfirm={(paid) => handleConfirm(m, paid)}
                  />
                ))}
              {!settled && (
                <Pressable onPress={handleClose} style={{ marginTop: 16, alignItems: 'center' }}>
                  <Text style={text.muted}>Close bill now</Text>
                </Pressable>
              )}
            </>
          )}
        </View>
      )}

      {!settled && items.length > 0 && (
        <Pressable style={[styles.ghostBtn, { marginTop: 20 }]} onPress={shareBill}>
          <Text style={styles.ghostBtnText}>Send the bill to the group</Text>
        </Pressable>
      )}
    </ScrollView>
  );
}

/* ================================================================ parts */

function YouOwe(props: {
  amount: number;
  payerName: string;
  qrUrl: string | null;
  status: Member['paid_status'];
  busy: boolean;
  onPaid: () => void;
}) {
  if (props.amount <= 0) {
    return <Text style={[text.muted, { marginTop: 10 }]}>You don't owe anything on this bill.</Text>;
  }
  return (
    <>
      <Text style={[text.body, { marginTop: 10 }]}>
        You owe {props.payerName} <Text style={{ color: colors.primary, fontWeight: '800' }}>{rm(props.amount)}</Text>
      </Text>
      {props.qrUrl && <QrImage uri={props.qrUrl} />}
      <Text style={[text.muted, { textAlign: 'center', marginBottom: 12 }]}>
        Screenshot this QR and scan it in your bank or e-wallet app.
      </Text>

      {props.status === 'unpaid' && (
        <Pressable style={styles.primaryBtn} onPress={props.onPaid} disabled={props.busy}>
          {props.busy ? <ActivityIndicator color={colors.primaryInk} /> : <Text style={styles.primaryBtnText}>I've paid</Text>}
        </Pressable>
      )}
      {props.status === 'claimed' && (
        <View style={styles.statusBox}>
          <Text style={text.body}>⏳ Waiting for {props.payerName} to confirm</Text>
        </View>
      )}
      {props.status === 'confirmed' && (
        <View style={[styles.statusBox, { borderColor: colors.primary }]}>
          <Text style={[text.body, { color: colors.primary, fontWeight: '700' }]}>✓ {props.payerName} confirmed your payment</Text>
        </View>
      )}
    </>
  );
}

function PayerRow(props: {
  member: Member;
  amount: number;
  busy: boolean;
  onConfirm: (paid: boolean) => void;
}) {
  const { member, amount } = props;
  const status =
    amount <= 0
      ? 'Nothing to pay'
      : member.paid_status === 'confirmed'
        ? '✓ Paid'
        : member.paid_status === 'claimed'
          ? '⏳ Says they paid'
          : 'Not yet';

  return (
    <View style={styles.itemRow}>
      <View style={{ flex: 1 }}>
        <Text style={text.body}>
          {member.nickname} · {rm(amount)}
        </Text>
        <Text style={[text.muted, member.paid_status === 'claimed' && { color: colors.primary }]}>{status}</Text>
      </View>
      {amount > 0 && member.paid_status !== 'confirmed' && (
        <Pressable style={styles.smallBtn} onPress={() => props.onConfirm(true)} disabled={props.busy}>
          <Text style={styles.smallBtnText}>Got it</Text>
        </Pressable>
      )}
      {amount > 0 && member.paid_status === 'confirmed' && (
        <Pressable onPress={() => props.onConfirm(false)} disabled={props.busy} hitSlop={8}>
          <Text style={text.muted}>Undo</Text>
        </Pressable>
      )}
    </View>
  );
}

function ManualItem(props: {
  code: string;
  members: Member[];
  defaultEater: string;
  onAdded: () => void;
}) {
  const [label, setLabel] = useState('');
  const [amount, setAmount] = useState('');
  const [eaters, setEaters] = useState<string[]>([props.defaultEater]);
  const [busy, setBusy] = useState(false);

  async function add() {
    const value = parseFloat(amount);
    if (!label.trim()) return Alert.alert('Name the item', 'e.g. Nasi lemak');
    if (isNaN(value) || value <= 0) return Alert.alert('Check the price', 'Enter a number above 0.');
    setBusy(true);
    try {
      await addBillItem(props.code, label.trim(), value, eaters);
      setLabel('');
      setAmount('');
      props.onAdded();
    } catch (e: any) {
      Alert.alert("Couldn't add that", e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.card}>
      <Text style={text.heading}>Add an item</Text>
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
        <TextInput
          style={[styles.input, { flex: 2 }]}
          value={label}
          onChangeText={setLabel}
          placeholder="Nasi lemak"
          placeholderTextColor={colors.muted}
        />
        <TextInput
          style={[styles.input, { flex: 1 }]}
          value={amount}
          onChangeText={setAmount}
          placeholder="12.50"
          placeholderTextColor={colors.muted}
          keyboardType="decimal-pad"
        />
      </View>
      <Text style={[text.muted, { marginTop: 12 }]}>Who had it?</Text>
      <View style={styles.chips}>
        {props.members.map((m) => {
          const on = eaters.includes(m.id);
          return (
            <Pressable
              key={m.id}
              onPress={() => setEaters((p) => (on ? p.filter((x) => x !== m.id) : [...p, m.id]))}
              style={[styles.chip, on && styles.chipOn]}
            >
              <Text style={[styles.chipText, on && { color: colors.primaryInk }]}>{m.nickname}</Text>
            </Pressable>
          );
        })}
      </View>
      <Pressable style={styles.primaryBtn} onPress={add} disabled={busy}>
        <Text style={styles.primaryBtnText}>Add to bill</Text>
      </Pressable>
    </View>
  );
}

/** Shown when this phone isn't in the room yet (e.g. after reinstalling). */
function SeatPicker(props: { code: string; room: Room; members: Member[]; onDone: () => void }) {
  const [nickname, setNickname] = useState('');
  const [busy, setBusy] = useState(false);
  const open = props.room.status === 'decided' || props.room.status === 'billing';
  const seats = props.members.filter(
    (m) => m.user_id !== props.room.payer_id && m.paid_status !== 'confirmed'
  );

  useEffect(() => {
    AsyncStorage.getItem('nickname').then((n) => n && setNickname(n));
  }, []);

  async function take(member: Member) {
    setBusy(true);
    try {
      await claimSeat(props.code, member.id);
      props.onDone();
    } catch (e: any) {
      Alert.alert("Couldn't do that", e.message);
    } finally {
      setBusy(false);
    }
  }

  async function joinNew() {
    if (!nickname.trim()) return Alert.alert('Your name?', 'Enter a name first.');
    setBusy(true);
    try {
      const userId = await ensureSignedIn();
      await joinRoom(props.code, userId, nickname.trim());
      await AsyncStorage.setItem('nickname', nickname.trim());
      props.onDone();
    } catch (e: any) {
      Alert.alert("Couldn't join", e.message);
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <View style={styles.centre}>
        <Text style={text.heading}>This bill is closed</Text>
        <Text style={[text.muted, { textAlign: 'center', marginTop: 8 }]}>Everyone has already paid.</Text>
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Text style={text.heading}>Which one are you?</Text>
      <Text style={[text.muted, { marginTop: 6 }]}>
        If you were at this meal but reinstalled the app or switched phones, pick your name to get your place back.
      </Text>
      <View style={styles.card}>
        {seats.length === 0 && <Text style={text.muted}>No open seats on this bill.</Text>}
        {seats.map((m) => (
          <Pressable key={m.id} style={styles.itemRow} onPress={() => take(m)} disabled={busy}>
            <Text style={text.body}>{m.nickname}</Text>
            <Text style={styles.link}>That's me</Text>
          </Pressable>
        ))}
      </View>

      <Text style={[styles.label, { marginTop: 24 }]}>Not on the list? Join as</Text>
      <TextInput
        style={styles.input}
        value={nickname}
        onChangeText={setNickname}
        placeholder="Your name"
        placeholderTextColor={colors.faint}
        maxLength={20}
      />
      <Pressable style={[styles.ghostBtn, { marginTop: 12 }]} onPress={joinNew} disabled={busy}>
        {busy ? <ActivityIndicator color={colors.primary} /> : <Text style={styles.ghostBtnText}>Join this bill</Text>}
      </Pressable>
    </ScrollView>
  );
}

/** The payer's QR, or a clear message if the picture can't be loaded. */
function QrImage({ uri }: { uri: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [uri]);
  if (failed) {
    return (
      <View style={[styles.statusBox, { marginVertical: 12 }]}>
        <Text style={text.muted}>The QR picture couldn't be loaded. Ask the payer to upload it again.</Text>
      </View>
    );
  }
  return <Image source={{ uri }} style={styles.qr} resizeMode="contain" onError={() => setFailed(true)} />;
}

function SummaryRow({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.itemRow}>
      <Text style={text.muted}>{label}</Text>
      <Text style={text.muted}>{rm(value)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { padding: 24, paddingBottom: 48 },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  big: { fontSize: 56, marginBottom: 8 },
  wide: { alignSelf: 'stretch' },
  label: { ...text.muted, marginBottom: 6 },
  link: { color: colors.primary, fontWeight: '700' },
  banner: {
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: 18,
    marginBottom: 20,
    backgroundColor: colors.cardWarm,
    gap: 4,
  },
  emptyCard: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 24,
    alignItems: 'center',
  },
  input: {
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.card,
    borderRadius: radius.md,
    padding: 14,
    fontSize: 16,
    color: colors.ink,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  chip: {
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.card,
    borderRadius: 999,
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.ink, fontWeight: '600' },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 20,
    marginTop: 20,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingTop: 14,
    marginTop: 6,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    gap: 12,
  },
  tick: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: colors.faint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tickOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  tickMark: { color: colors.primaryInk, fontWeight: '900', fontSize: 14 },
  money: { ...text.body, fontWeight: '700' },
  rule: { height: 1, backgroundColor: colors.line, marginVertical: 8 },
  warning: {
    backgroundColor: colors.dangerBg,
    borderRadius: radius.md,
    padding: 14,
    marginTop: 16,
  },
  qr: { width: '100%', height: 260, marginVertical: 12 },
  statusBox: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.md,
    padding: 14,
    alignItems: 'center',
  },
  primaryBtn: {
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    padding: 16,
    alignItems: 'center',
    marginTop: 16,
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
  smallBtn: {
    backgroundColor: colors.primary,
    borderRadius: radius.sm,
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  smallBtnText: { color: colors.primaryInk, fontWeight: '700' },
});
