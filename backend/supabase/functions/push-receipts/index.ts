// push-receipts — checks Expo delivery receipts (Notifs & State §4.4).
//
// Called by the 15-minute cron job. Marks deliveries delivered or failed and
// deletes device tokens that Expo reports as DeviceNotRegistered.
//
// Deploy: supabase functions deploy push-receipts

import {
  adminClient,
  checkWebhookSecret,
  CORS_HEADERS,
  EXPO_RECEIPTS_URL,
  json,
} from '../_shared/push.ts';

const CHUNK_SIZE = 300;
const MIN_AGE_MS = 60_000;

type DeliveryRow = {
  id: string;
  notification_id: string;
  device_token_id: string | null;
  ticket_id: string | null;
};

type Receipt = {
  status?: string;
  message?: string;
  details?: { error?: string };
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }
  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405);
  }
  const supabase = adminClient();
  if (!(await checkWebhookSecret(req, supabase))) {
    return json({ error: 'Unauthorized' }, 401);
  }
  const cutoff = new Date(Date.now() - MIN_AGE_MS).toISOString();

  const { data, error } = await supabase
    .from('push_deliveries')
    .select('id, notification_id, device_token_id, ticket_id')
    .eq('status', 'sent')
    .not('ticket_id', 'is', null)
    .is('checked_at', null)
    .lte('created_at', cutoff)
    .order('created_at', { ascending: true })
    .limit(1000);

  if (error) return json({ error: error.message }, 500);

  const rows = (data ?? []) as DeliveryRow[];
  if (rows.length === 0) return json({ checked: 0, delivered: 0, failed: 0, pruned: 0 });

  const accessToken = Deno.env.get('EXPO_ACCESS_TOKEN') ?? '';
  let delivered = 0;
  let failed = 0;
  let pruned = 0;

  for (let offset = 0; offset < rows.length; offset += CHUNK_SIZE) {
    const batch = rows.slice(offset, offset + CHUNK_SIZE);
    const ids = batch.map((row) => row.ticket_id as string);

    let receipts: Record<string, Receipt> = {};
    let requestError: string | null = null;

    try {
      const response = await fetch(EXPO_RECEIPTS_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({ ids }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        requestError = payload?.errors?.[0]?.message ?? `Expo HTTP ${response.status}`;
      } else {
        receipts = (payload?.data ?? {}) as Record<string, Receipt>;
      }
    } catch (error) {
      requestError = error instanceof Error ? error.message : String(error);
    }

    const checkedAt = new Date().toISOString();

    for (const row of batch) {
      if (requestError) {
        await supabase
          .from('push_deliveries')
          .update({ status: 'failed', error: requestError, checked_at: checkedAt })
          .eq('id', row.id);
        failed += 1;
        continue;
      }

      const receipt = row.ticket_id ? receipts[row.ticket_id] : undefined;
      if (!receipt) {
        await supabase
          .from('push_deliveries')
          .update({ status: 'failed', error: 'No receipt from Expo', checked_at: checkedAt })
          .eq('id', row.id);
        failed += 1;
        continue;
      }

      if (receipt.status === 'ok') {
        await supabase
          .from('push_deliveries')
          .update({ status: 'delivered', error: null, checked_at: checkedAt })
          .eq('id', row.id);
        delivered += 1;
        continue;
      }

      const code = receipt.details?.error ?? null;
      const message = receipt.message ?? code ?? 'Delivery failed';

      await supabase
        .from('push_deliveries')
        .update({ status: 'failed', error: message, checked_at: checkedAt })
        .eq('id', row.id);
      failed += 1;

      if (row.device_token_id && code === 'DeviceNotRegistered') {
        await supabase.from('device_tokens').delete().eq('id', row.device_token_id);
        pruned += 1;
      } else if (row.device_token_id) {
        await supabase
          .from('device_tokens')
          .update({ last_error: message })
          .eq('id', row.device_token_id);
      }
    }
  }

  return json({ checked: rows.length, delivered, failed, pruned });
});
