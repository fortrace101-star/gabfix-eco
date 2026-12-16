// Shared push helpers for the Edge Functions `push-dispatch` and `push-receipts`.

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

export const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
export const EXPO_RECEIPTS_URL = 'https://exp.host/--/api/v2/push/getReceipts';

export const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-push-secret',
};

function readKeys(name: string): Record<string, string> {
  try {
    return JSON.parse(Deno.env.get(name) ?? '{}');
  } catch {
    return {};
  }
}

export function adminClient(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const key =
    readKeys('SUPABASE_SECRET_KEYS').default ??
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ??
    readKeys('SUPABASE_SERVICE_ROLE_KEYS').default ??
    '';
  if (!url || !key) {
    console.error('[push] SUPABASE_URL and a service key are required');
  }
  return createClient(url, key, { auth: { persistSession: false } });
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

/**
 * Shared secret check. The secret lives in `push_settings.webhook_secret` (the
 * database generates it; triggers and cron sweeps send it as `x-push-secret`).
 * When no secret is configured, the call is allowed.
 */
export async function checkWebhookSecret(
  req: Request,
  supabase: SupabaseClient,
): Promise<boolean> {
  const header = req.headers.get('x-push-secret') ?? '';
  let expected = '';
  try {
    const { data } = await supabase
      .from('push_settings')
      .select('webhook_secret')
      .eq('id', true)
      .maybeSingle();
    expected = typeof data?.webhook_secret === 'string' ? data.webhook_secret : '';
  } catch {
    expected = '';
  }
  if (!expected) return true;
  return header === expected;
}

export type NotificationRow = {
  id: string;
  user_id: string;
  title: string;
  body: string;
  category: string | null;
  data: Record<string, unknown> | null;
  push_state: string;
};

export type Preferences = {
  push_enabled?: boolean | null;
  quiet_hours_enabled?: boolean | null;
  quiet_start?: string | null;
  quiet_end?: string | null;
  promotions?: boolean | null;
};

const DEFAULT_QUIET_START = '21:00:00';
const DEFAULT_QUIET_END = '07:00:00';

function toMinutes(value: string | null | undefined, fallback: number): number {
  const match = /^(\d{1,2}):(\d{2})/.exec((value ?? '').trim());
  if (!match) return fallback;
  return Number(match[1]) * 60 + Number(match[2]);
}

/** Current hour * 60 + minute in Africa/Kampala. */
export function kampalaMinutes(now = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Kampala',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24;
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  return hour * 60 + minute;
}

export function inQuietHours(
  nowMinutes: number,
  start: string | null | undefined,
  end: string | null | undefined,
): boolean {
  const from = toMinutes(start ?? DEFAULT_QUIET_START, 21 * 60);
  const to = toMinutes(end ?? DEFAULT_QUIET_END, 7 * 60);
  if (from === to) return false;
  if (from < to) return nowMinutes >= from && nowMinutes < to;
  return nowMinutes >= from || nowMinutes < to;
}

export type DeliveryDecision = 'send' | 'skip';

/**
 * Owner decisions (2026-12-15):
 * - Quiet hours apply to manager, admin and customer relations for booking events.
 * - Customer and technician booking events always deliver (D26).
 * - promo and sales always honour quiet hours; system always delivers.
 */
export function deliveryDecision(
  notification: NotificationRow,
  role: string,
  prefs: Preferences | null,
  now = new Date(),
): DeliveryDecision {
  if (prefs?.push_enabled === false) return 'skip';

  const category = notification.category ?? 'booking';
  if (category === 'system') return 'send';
  if (category === 'promo' && prefs?.promotions === false) return 'skip';

  const quietEnabled = prefs?.quiet_hours_enabled !== false;
  const deskStaff =
    role === 'manager' || role === 'admin' || role === 'customer_relations';

  // Sales pushes (proposal decision, commission, follow-up reminders) honour
  // quiet hours for every recipient; the Alerts row is still written.
  if (quietEnabled && (deskStaff || category === 'promo' || category === 'sales')) {
    if (inQuietHours(kampalaMinutes(now), prefs?.quiet_start, prefs?.quiet_end)) {
      return 'skip';
    }
  }
  return 'send';
}
