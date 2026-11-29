/**
 * Supabase client + anonymous sign-in.
 *
 * Why anonymous auth instead of no auth at all: it gives every device a
 * real auth.uid(), which is what the Row Level Security policies in
 * supabase/schema.sql check against. Guests still never see a signup
 * form — they just type a nickname.
 *
 * SECURITY NOTE for your report: the key below is the *anon* key. It is
 * designed to be public and shipped in the app; RLS is what protects the
 * data. The service_role key must NEVER appear in this repo.
 */

import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

if (!url || !anonKey) {
  throw new Error(
    'Missing Supabase config. Copy .env.example to .env and fill it in, then restart Expo.'
  );
}

export const supabase = createClient(url, anonKey, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

/** Signs in anonymously once per device and returns the user id. */
export async function ensureSignedIn(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  if (data.session?.user) return data.session.user.id;

  const { data: signed, error } = await supabase.auth.signInAnonymously();
  if (error) throw error;
  return signed.user!.id;
}
