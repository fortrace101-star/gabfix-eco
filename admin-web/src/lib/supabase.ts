import { createClient } from '@supabase/supabase-js';
import type { Database } from './database.types';

const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || 'https://qdnlclphbnsddnixqnkv.supabase.co';
const anonKey =
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ||
  'sb_publishable_7yu15XAJUWBz8ch1hV2nkw_RGA48PQw';

export const supabaseUrl = url;

export const supabase = createClient<Database>(url, anonKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});
