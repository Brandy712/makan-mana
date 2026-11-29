/**
 * The bill after the meal: scanning the receipt, claiming items, paying
 * back, and finding bills you still owe on.
 *
 * Every write goes through a database function in
 * supabase/002_receipts_and_payments.sql, because these are actions a
 * normal member (not just the host) must be able to do, and some of
 * them (confirming a payment) only the payer may do.
 */

import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { supabase } from '../lib/supabase';
import { calculateSplit, type BillItem, type SplitResult } from '../lib/split';
import { parseReceipt, type ParsedReceipt } from '../lib/receiptParser';
import {
  getBillItems,
  getMembers,
  normaliseRoom,
  type Member,
  type Room,
} from './rooms';

/* --------------------------------------------------------- scanning */

/**
 * Shrinks the photo, sends it to the scan-receipt Edge Function for OCR,
 * and parses the text it gets back.
 *
 * The free OCR plan only takes photos up to 1 MB. A phone photo is
 * 3–5 MB, so it's resized to 1000 px wide first, which is still sharp
 * enough to read receipt text.
 */
export async function scanReceipt(photoUri: string): Promise<ParsedReceipt> {
  let base64 = await shrink(photoUri, 1000, 0.6);
  if (base64.length * 0.75 > 950_000) base64 = await shrink(photoUri, 800, 0.4);

  const { data, error } = await supabase.functions.invoke('scan-receipt', {
    body: { image: `data:image/jpeg;base64,${base64}` },
  });

  if (error) {
    // The function's own error message is more useful than "non-2xx"
    let message = 'Scanning failed. Check your internet and try again.';
    try {
      const body = await (error as any).context?.json?.();
      if (body?.error) message = body.error;
    } catch {}
    throw new Error(message);
  }

  return parseReceipt(data?.text ?? '');
}

async function shrink(uri: string, width: number, compress: number): Promise<string> {
  const context = ImageManipulator.manipulate(uri);
  context.resize({ width });
  const rendered = await context.renderAsync();
  const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress, base64: true });
  return saved.base64 ?? '';
}

/** Saves reviewed receipt items to the bill, with nobody assigned yet. */
export async function applyReceipt(
  code: string,
  receipt: {
    items: { label: string; amount: number }[];
    addService: boolean;
    addSst: boolean;
    serviceCharge: number;
    sst: number;
    adjustments: number; // rounding + discount, shared out like rounding
    total: number | null;
  },
  replaceExisting: boolean
) {
  const { error } = await supabase.rpc('apply_receipt', {
    p_code: code,
    p_items: receipt.items,
    p_include: !receipt.addService && !receipt.addSst,
    p_service: receipt.serviceCharge,
    p_sst: receipt.sst,
    p_rounding: receipt.adjustments,
    p_total: receipt.total,
    p_replace: replaceExisting,
    p_add_service: receipt.addService,
    p_add_sst: receipt.addSst,
  });
  if (error) throw error;
}

/**
 * Switch the service charge and SST on or off for this bill. Any member
 * can do it; the database refuses once someone has said "I've paid".
 */
export async function setCharges(code: string, addService: boolean, addSst: boolean) {
  const { error } = await supabase.rpc('set_charges', {
    p_code: code,
    p_service: addService,
    p_sst: addSst,
  });
  if (error) throw error;
}

/* ---------------------------------------------------------- claiming */

/** "I had this" — tap again to undo. Can be done for a friend too. */
export async function toggleEater(itemId: string, memberId: string) {
  const { error } = await supabase.rpc('toggle_eater', { p_item: itemId, p_member: memberId });
  if (error) throw error;
}

/* ----------------------------------------------------------- paying */

export async function claimPaid(code: string) {
  const { error } = await supabase.rpc('claim_paid', { p_code: code });
  if (error) throw error;
}

export async function confirmPaid(memberId: string, paid: boolean) {
  const { error } = await supabase.rpc('confirm_paid', { p_member: memberId, p_paid: paid });
  if (error) throw error;
}

export async function closeBill(code: string) {
  const { error } = await supabase.rpc('close_bill', { p_code: code });
  if (error) throw error;
}

/** After reinstalling: take back your old seat on an open bill. */
export async function claimSeat(code: string, memberId: string) {
  const { error } = await supabase.rpc('claim_seat', { p_code: code, p_member: memberId });
  if (error) throw error;
}

/* ------------------------------------------------------- the maths */

/** The one place the bill screen and home screen both get totals from. */
export function splitFor(room: Room | null, members: Member[], items: BillItem[]): SplitResult {
  return calculateSplit({
    items,
    memberIds: members.map((m) => m.id),
    taxPct: room?.tax_pct ?? 6,
    servicePct: room?.service_pct ?? 10,
    // payer_id holds an auth user id, but shares are keyed by members.id
    payerId: members.find((m) => m.user_id === room?.payer_id)?.id ?? null,
    addService: room?.charge_service ?? true,
    addTax: room?.charge_sst ?? true,
    serviceAmount: room?.service_amount ?? null,
    taxAmount: room?.sst_amount ?? null,
    rounding: room?.rounding_amount ?? 0,
  });
}

/* ---------------------------------------------- bills you still owe */

export type OpenBill = {
  code: string;
  place: string | null;
  role: 'payer' | 'owes';
  /** What you owe, or (if you paid) what others still owe you. */
  amount: number;
  payerName: string | null;
  /** For 'owes': your status. For 'payer': how many still to confirm. */
  myStatus: Member['paid_status'];
  waitingOn: number;
};

/**
 * Bills this phone is part of that aren't settled yet. Shown on the home
 * screen so someone who closed the app can get straight back to what
 * they owe. Works across app restarts because the anonymous sign-in is
 * saved on the phone (see src/lib/supabase.ts).
 */
export async function getMyOpenBills(userId: string): Promise<OpenBill[]> {
  const { data, error } = await supabase
    .from('members')
    .select('room_code, rooms!inner(*)')
    .eq('user_id', userId)
    .in('rooms.status', ['decided', 'billing'])
    .gt('rooms.expires_at', new Date().toISOString());
  if (error) throw error;

  const bills = await Promise.all(
    (data ?? []).map(async (row: any): Promise<OpenBill | null> => {
      const room = normaliseRoom(row.rooms);
      const [members, items, place] = await Promise.all([
        getMembers(room.code),
        getBillItems(room.code),
        room.winner_id ? getPlaceName(room.winner_id) : Promise.resolve(null),
      ]);
      if (items.length === 0) return null; // nothing on the bill yet

      const split = splitFor(room, members, items);
      const me = members.find((m) => m.user_id === userId);
      const payer = members.find((m) => m.user_id === room.payer_id) ?? null;
      const owedBy = (m: Member) => split.shares.find((s) => s.memberId === m.id)?.total ?? 0;

      if (payer && payer.user_id === userId) {
        const unpaid = members.filter(
          (m) => m.id !== payer.id && m.paid_status !== 'confirmed' && owedBy(m) > 0
        );
        if (unpaid.length === 0) return null;
        return {
          code: room.code,
          place,
          role: 'payer',
          amount: unpaid.reduce((a, m) => a + owedBy(m), 0),
          payerName: payer.nickname,
          myStatus: 'confirmed',
          waitingOn: unpaid.length,
        };
      }

      if (!me || me.paid_status === 'confirmed' || owedBy(me) <= 0) return null;
      return {
        code: room.code,
        place,
        role: 'owes',
        amount: owedBy(me),
        payerName: payer?.nickname ?? null,
        myStatus: me.paid_status,
        waitingOn: 0,
      };
    })
  );

  return bills.filter((b): b is OpenBill => b !== null);
}

async function getPlaceName(candidateId: string): Promise<string | null> {
  const { data } = await supabase
    .from('candidates')
    .select('name')
    .eq('id', candidateId)
    .maybeSingle();
  return data?.name ?? null;
}

/** Live updates for the bill screen: items claimed, payments, QR uploaded. */
export function subscribeToBill(code: string, onChange: () => void) {
  const channel = supabase
    .channel(`bill:${code}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'bill_items', filter: `room_code=eq.${code}` },
      onChange
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'members', filter: `room_code=eq.${code}` },
      onChange
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'rooms', filter: `code=eq.${code}` },
      onChange
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}
