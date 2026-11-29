/**
 * Every database call the app makes, in one place.
 *
 * Screens stay about UI; this file stays about data. If a query breaks,
 * you know it is here — which matters when you are asked to debug live.
 */

import { supabase } from '../lib/supabase';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { base64ToBytes } from '../lib/base64';
import { findPlaces } from './places';

export type Room = {
  code: string;
  host_id: string;
  cuisine: string | null;
  lat: number;
  lng: number;
  radius_m: number;
  status: 'lobby' | 'voting' | 'decided' | 'billing' | 'settled';
  winner_id: string | null;
  payer_id: string | null;
  qr_url: string | null;
  tax_pct: number;
  service_pct: number;
  // From a scanned receipt (supabase/002_receipts_and_payments.sql)
  prices_include_charges: boolean;
  charge_service: boolean; // add a service charge? (005_optional_charges.sql)
  charge_sst: boolean;     // add SST?
  service_amount: number | null;
  sst_amount: number | null;
  rounding_amount: number;
  receipt_total: number | null;
  expires_at: string;
};

export type PaidStatus = 'unpaid' | 'claimed' | 'confirmed';
export type Member = { id: string; user_id: string; nickname: string; paid_status: PaidStatus };
export type Candidate = {
  id: string;
  name: string;
  cuisine: string | null;
  lat: number;
  lng: number;
  source: 'google' | 'osm' | 'backup';
  address: string | null;
  rating: number | null;
  rating_count: number | null;
  photo_url: string | null;
  photo_author: string | null;
};

/** Six characters, no 0/O/1/I — people read these codes out loud. */
export function generateCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return code;
}

export async function createRoom(params: {
  userId: string;
  nickname: string;
  cuisine: string | null;
  lat: number;
  lng: number;
  radiusM: number;
}): Promise<{ code: string; notice: string | null }> {
  const { places, notice } = await findPlaces(
    params.lat,
    params.lng,
    params.radiusM,
    params.cuisine
  );

  if (places.length === 0) {
    throw new Error(
      'No restaurants found there. Try a wider distance or a different location.'
    );
  }

  const code = generateCode();

  const { error: roomError } = await supabase.from('rooms').insert({
    code,
    host_id: params.userId,
    cuisine: params.cuisine,
    lat: params.lat,
    lng: params.lng,
    radius_m: params.radiusM,
    status: 'lobby',
  });
  if (roomError) throw roomError;

  const { error: candidateError } = await supabase.from('candidates').insert(
    places.map((p) => ({
      room_code: code,
      osm_id: p.osmId,
      name: p.name,
      cuisine: p.cuisine,
      lat: p.lat,
      lng: p.lng,
      source: p.source ?? 'osm',
      address: p.address ?? null,
      rating: p.rating ?? null,
      rating_count: p.ratingCount ?? null,
      photo_url: p.photoUrl ?? null,
      photo_author: p.photoAuthor ?? null,
    }))
  );
  if (candidateError) throw candidateError;

  await joinRoom(code, params.userId, params.nickname);
  return { code, notice };
}

export async function joinRoom(code: string, userId: string, nickname: string) {
  const { data: room } = await supabase
    .from('rooms')
    .select('code')
    .eq('code', code)
    .maybeSingle();

  if (!room) throw new Error('No room with that code. Check it and try again.');

  const { error } = await supabase
    .from('members')
    .upsert(
      { room_code: code, user_id: userId, nickname },
      { onConflict: 'room_code,user_id' }
    );
  if (error) throw error;
}

export async function getRoom(code: string): Promise<Room | null> {
  const { data } = await supabase
    .from('rooms')
    .select('*')
    .eq('code', code)
    .maybeSingle();
  return data ? normaliseRoom(data) : null;
}

/** Postgres numeric columns arrive as strings; turn them into numbers. */
export function normaliseRoom(r: any): Room {
  const num = (v: any) => (v === null || v === undefined ? null : Number(v));
  return {
    ...r,
    tax_pct: Number(r.tax_pct),
    service_pct: Number(r.service_pct),
    prices_include_charges: !!r.prices_include_charges,
    charge_service: r.charge_service ?? !r.prices_include_charges,
    charge_sst: r.charge_sst ?? !r.prices_include_charges,
    service_amount: num(r.service_amount),
    sst_amount: num(r.sst_amount),
    rounding_amount: Number(r.rounding_amount ?? 0),
    receipt_total: num(r.receipt_total),
  };
}

export async function getMembers(code: string): Promise<Member[]> {
  const { data } = await supabase
    .from('members')
    .select('id, user_id, nickname, paid_status')
    .eq('room_code', code)
    .order('joined_at');
  return (data ?? []) as Member[];
}

export async function getCandidates(code: string): Promise<Candidate[]> {
  const { data } = await supabase
    .from('candidates')
    .select('id, name, cuisine, lat, lng, source, address, rating, rating_count, photo_url, photo_author')
    .eq('room_code', code);
  return (data ?? []).map((c: any) => ({
    ...c,
    rating: c.rating === null ? null : Number(c.rating),
  })) as Candidate[];
}

export async function castVote(
  code: string,
  candidateId: string,
  userId: string,
  liked: boolean
) {
  const { error } = await supabase
    .from('votes')
    .upsert(
      { room_code: code, candidate_id: candidateId, user_id: userId, liked },
      { onConflict: 'candidate_id,user_id' }
    );
  if (error) throw error;
}

export async function getVotes(code: string) {
  const { data } = await supabase
    .from('votes')
    .select('candidate_id, user_id, liked')
    .eq('room_code', code);
  return (data ?? []).map((v: any) => ({
    candidateId: v.candidate_id,
    userId: v.user_id,
    liked: v.liked,
  }));
}

/** Host only — RLS blocks anyone else. Used for "Start voting". */
export async function setRoomStatus(code: string, status: Room['status']) {
  const { error } = await supabase.from('rooms').update({ status }).eq('code', code);
  if (error) throw error;
}

/**
 * Any member can finish the vote, not just the host, so this goes
 * through the decide_room() database function (see schema.sql) instead
 * of a direct update, which RLS would quietly block for non-hosts.
 */
export async function setWinner(code: string, winnerId: string) {
  const { error } = await supabase.rpc('decide_room', {
    p_code: code,
    p_winner: winnerId,
  });
  if (error) throw error;
}

/* ------------------------------------------------------------- the bill */

export async function getBillItems(code: string) {
  const { data } = await supabase
    .from('bill_items')
    .select('id, label, amount, eater_ids')
    .eq('room_code', code)
    .order('created_at');
  return (data ?? []).map((i: any) => ({
    id: i.id,
    label: i.label,
    amount: Number(i.amount),
    eaterIds: i.eater_ids ?? [],
  }));
}

export async function addBillItem(
  code: string,
  label: string,
  amount: number,
  eaterIds: string[]
) {
  const { error } = await supabase
    .from('bill_items')
    .insert({ room_code: code, label, amount, eater_ids: eaterIds });
  if (error) throw error;
}

export async function deleteBillItem(id: string) {
  const { error } = await supabase.from('bill_items').delete().eq('id', id);
  if (error) throw error;
}


/**
 * Uploads the payer's own DuitNow QR screenshot.
 * We display their QR — we never generate a payment QR ourselves, which
 * would need bank integration and is out of scope.
 *
 * The payer often isn't the host, so the room is updated through the
 * set_payer() database function rather than a direct update.
 */
export async function uploadPaymentQr(
  code: string,
  fileUri: string
): Promise<string> {
  // Re-save the picture as a JPEG no wider than 900 px before uploading.
  // Phone screenshots are usually large PNGs: uploading them labelled as
  // JPEG, or reading them with fetch(), can leave an empty or unreadable
  // file on some phones, and then the QR never shows. Converting first
  // means the file always matches its type and is a sensible size.
  const context = ImageManipulator.manipulate(fileUri);
  context.resize({ width: 900 });
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.9, base64: true });
  const bytes = base64ToBytes(saved.base64 ?? '');
  if (bytes.length === 0) {
    throw new Error("Couldn't read that picture. Try another screenshot of your QR.");
  }

  const path = `${code}/${Date.now()}.jpg`;
  const { error: uploadError } = await supabase.storage
    .from('qr')
    .upload(path, bytes, { contentType: 'image/jpeg', upsert: true });
  if (uploadError) throw uploadError;

  const { data } = supabase.storage.from('qr').getPublicUrl(path);

  const { error } = await supabase.rpc('set_payer', {
    p_code: code,
    p_qr_url: data.publicUrl,
  });
  if (error) throw error;

  return data.publicUrl;
}

/**
 * Live updates. Supabase pushes database changes over a websocket, so
 * every phone in the room sees joins and votes without polling.
 */
export function subscribeToRoom(code: string, onChange: () => void) {
  const channel = supabase
    .channel(`room:${code}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'members', filter: `room_code=eq.${code}` },
      onChange
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'votes', filter: `room_code=eq.${code}` },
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
