// push-dispatch — the single sender for notification pushes (Notifs & State §4.4).
//
// Called by the `notifications` INSERT trigger (one `notification_id`) and by the
// one-minute cron sweep (`pending: true`). Reads the notification, checks quiet
// hours, sends Expo messages in batches of 100, writes `push_deliveries` and sets
// `notifications.push_state` to sent | skipped | failed.
//
// Deploy: supabase functions deploy push-dispatch

import {
  adminClient,
  checkWebhookSecret,
  CORS_HEADERS,
  deliveryDecision,
  EXPO_PUSH_URL,
  json,
  type NotificationRow,
  type Preferences,
} from '../_shared/push.ts';

const CHUNK_SIZE = 100;
const PENDING_WINDOW_HOURS = 2;

type DeviceToken = { id: string; expo_push_token: string };

type Ticket = {
  status?: string;
  id?: string;
  message?: string;
  details?: { error?: string };
};

async function setPushState(
  supabase: ReturnType<typeof adminClient>,
  id: string,
  state: 'sent' | 'skipped' | 'failed',
) {
  await supabase.from('notifications').update({ push_state: state }).eq('id', id);
}

async function dispatchOne(
  supabase: ReturnType<typeof adminClient>,
  notification: NotificationRow,
) {
  if (notification.push_state !== 'pending') {
    return { id: notification.id, state: notification.push_state, skipped: true };
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role, status')
    .eq('id', notification.user_id)
    .maybeSingle();

  if (!profile || profile.status !== 'active') {
    await setPushState(supabase, notification.id, 'skipped');
    return { id: notification.id, state: 'skipped', reason: 'inactive recipient' };
  }

  const { data: prefs } = await supabase
    .from('notification_preferences')
    .select('push_enabled, quiet_hours_enabled, quiet_start, quiet_end, promotions')
    .eq('user_id', notification.user_id)
    .maybeSingle();

  if (deliveryDecision(notification, String(profile.role), prefs as Preferences | null) === 'skip') {
    await setPushState(supabase, notification.id, 'skipped');
    return { id: notification.id, state: 'skipped', reason: 'quiet hours or preference' };
  }

  const { data: devices } = await supabase
    .from('device_tokens')
    .select('id, expo_push_token')
    .eq('user_id', notification.user_id)
    .is('disabled_at', null)
    .not('expo_push_token', 'is', null);

  const tokens = (devices ?? []) as DeviceToken[];
  if (tokens.length === 0) {
    await setPushState(supabase, notification.id, 'skipped');
    return { id: notification.id, state: 'skipped', reason: 'no device tokens' };
  }

  const category = notification.category ?? 'booking';
  const channelId = category === 'system' || category === 'promo' ? 'updates' : 'critical';
  const accessToken = Deno.env.get('EXPO_ACCESS_TOKEN') ?? '';
  const inserted: { status: string }[] = [];

  // Launcher icon badge must match the unread Alerts count (chat excluded).
  const { count: unreadCount } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', notification.user_id)
    .is('read_at', null)
    .neq('type', 'chat');
  const badge = typeof unreadCount === 'number' ? unreadCount : undefined;

  for (let offset = 0; offset < tokens.length; offset += CHUNK_SIZE) {
    const batch = tokens.slice(offset, offset + CHUNK_SIZE);
    const messages = batch.map((device) => ({
      to: device.expo_push_token,
      title: notification.title,
      body: notification.body,
      data: notification.data ?? {},
      sound: 'default',
      priority: 'high',
      channelId,
      ...(badge !== undefined ? { badge } : {}),
    }));

    let tickets: Ticket[] = [];
    let failure: string | null = null;

    try {
      const response = await fetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify(messages),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        failure =
          payload?.errors?.[0]?.message ?? `Expo HTTP ${response.status}`;
      } else {
        tickets = Array.isArray(payload?.data) ? payload.data : [];
      }
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
    }

    const deliveries = batch.map((device, index) => {
      const ticket = tickets[index];
      if (failure || !ticket) {
        return {
          notification_id: notification.id,
          device_token_id: device.id,
          ticket_id: null,
          status: 'failed' as const,
          error: failure ?? 'No ticket returned by Expo',
        };
      }
      if (ticket.status === 'ok') {
        return {
          notification_id: notification.id,
          device_token_id: device.id,
          ticket_id: ticket.id ?? null,
          status: 'sent' as const,
          error: null,
        };
      }
      return {
        notification_id: notification.id,
        device_token_id: device.id,
        ticket_id: ticket.id ?? null,
        status: 'failed' as const,
        error: ticket.message ?? ticket.details?.error ?? 'Expo rejected the message',
      };
    });

    const { error } = await supabase.from('push_deliveries').insert(deliveries);
    if (error) console.error('[push-dispatch] push_deliveries insert failed', error.message);
    inserted.push(...deliveries);
  }

  const sentCount = inserted.filter((row) => row.status === 'sent').length;
  const nextState = sentCount > 0 ? 'sent' : 'failed';
  await setPushState(supabase, notification.id, nextState);

  return { id: notification.id, state: nextState, sent: sentCount, failed: inserted.length - sentCount };
}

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

  const body = await req.json().catch(() => ({}));
  const columns = 'id, user_id, title, body, category, data, push_state';

  let rows: NotificationRow[] = [];

  if (body?.notification_id) {
    const { data, error } = await supabase
      .from('notifications')
      .select(columns)
      .eq('id', body.notification_id)
      .maybeSingle();
    if (error) return json({ error: error.message }, 500);
    if (data) rows = [data as NotificationRow];
  } else if (body?.pending) {
    const since = new Date(Date.now() - PENDING_WINDOW_HOURS * 60 * 60 * 1000).toISOString();
    const { data, error } = await supabase
      .from('notifications')
      .select(columns)
      .eq('push_state', 'pending')
      .gte('created_at', since)
      .order('created_at', { ascending: true })
      .limit(50);
    if (error) return json({ error: error.message }, 500);
    rows = (data ?? []) as NotificationRow[];
  } else {
    return json({ error: 'Expected notification_id or pending' }, 400);
  }

  const results = [];
  for (const row of rows) {
    try {
      results.push(await dispatchOne(supabase, row));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error('[push-dispatch] failed for', row.id, message);
      await setPushState(supabase, row.id, 'failed');
      results.push({ id: row.id, state: 'failed', error: message });
    }
  }

  return json({ processed: results.length, results });
});
