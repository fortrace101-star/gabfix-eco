// push-dispatch — the single sender for notification pushes (Notifs & State §4.4).
//
// Called by the `notifications` INSERT trigger (one `notification_id`) and by the
// one-minute cron sweep (`pending: true`). Reads the notification, checks quiet
// hours, sends Expo messages in batches of 100, writes `push_deliveries` and sets
// `notifications.push_state` to sent | skipped | failed.
//
// Deploy: supabase functions deploy push-dispatch

import webpush from 'npm:web-push@3.6.7';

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

const PENDING_WINDOW_HOURS = 2;

type DeviceToken = { id: string; expo_push_token: string };

type WebSubscription = {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
};

/** VAPID keys for Web Push; unset means this deployment skips browser pushes. */
function vapidConfig(): { subject: string; publicKey: string; privateKey: string } | null {
  const rawSubject = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:ops@gabfix.example';
  // VAPID subjects must be a mailto: or https: URL. A bare email (or a value
  // saved without the scheme) is not valid and makes web-push throw before any
  // message is sent, so normalise it here.
  const subject =
    /^mailto:|^https?:/i.test(rawSubject.trim())
      ? rawSubject.trim()
      : `mailto:${rawSubject.trim()}`;
  const publicKey = Deno.env.get('VAPID_PUBLIC_KEY') ?? '';
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY') ?? '';
  if (!publicKey || !privateKey) return null;
  return { subject, publicKey, privateKey };
}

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

  // The same payload goes to Expo, to the web push and back to the in-app row.
  // `section` tells the app which part of the target page to land on; it is a
  // stable key, not a screen, so a missing value still opens the page.
  const data = {
    ...(notification.data ?? {}),
    section: (notification.data ?? {}).section ?? null,
    notificationId: notification.id,
  };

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

  const [{ data: devices }, { data: webRows }] = await Promise.all([
    supabase
      .from('device_tokens')
      .select('id, expo_push_token')
      .eq('user_id', notification.user_id)
      .is('disabled_at', null)
      .not('expo_push_token', 'is', null),
    supabase
      .from('web_push_subscriptions')
      .select('id, endpoint, p256dh, auth')
      .eq('user_id', notification.user_id),
  ]);

  const tokens = (devices ?? []) as DeviceToken[];
  const webSubscriptions = (webRows ?? []) as WebSubscription[];
  if (tokens.length === 0 && webSubscriptions.length === 0) {
    await setPushState(supabase, notification.id, 'skipped');
    return { id: notification.id, state: 'skipped', reason: 'no device tokens' };
  }

  const category = notification.category ?? 'booking';
  const channelId = category === 'system' || category === 'promo' ? 'updates' : 'critical';
  const accessToken = Deno.env.get('EXPO_ACCESS_TOKEN') ?? '';
  type DeliveryRow = {
    notification_id: string;
    device_token_id: string;
    ticket_id: string | null;
    status: 'sent' | 'failed';
    error: string | null;
  };
  const inserted: DeliveryRow[] = [];

  // Launcher icon badge must match the unread Alerts count (chat excluded).
  const { count: unreadCount } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', notification.user_id)
    .is('read_at', null)
    .neq('type', 'chat');
  const badge = typeof unreadCount === 'number' ? unreadCount : undefined;

  // Expo rejects a request that mixes push tokens from different Expo projects
  // ("All push notification messages in the same request must be for the same
  // project"). One account can be signed in on more than one of our apps, and
  // each app is its own Expo project, so a token is only ever sent on its own.
  for (const device of tokens) {
    const message = {
      to: device.expo_push_token,
      title: notification.title,
      body: notification.body,
      data,
      sound: 'default',
      priority: 'high',
      channelId,
      ...(badge !== undefined ? { badge } : {}),
    };

    let ticket: Ticket | undefined;
    let failure: string | null = null;

    try {
      const response = await fetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify([message]),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        failure =
          payload?.errors?.[0]?.message ?? `Expo HTTP ${response.status}`;
      } else {
        ticket = Array.isArray(payload?.data) ? payload.data[0] : undefined;
      }
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
    }

    let delivery: DeliveryRow;
    if (failure || !ticket) {
      delivery = {
        notification_id: notification.id,
        device_token_id: device.id,
        ticket_id: null,
        status: 'failed',
        error: failure ?? 'No ticket returned by Expo',
      };
    } else if (ticket.status === 'ok') {
      delivery = {
        notification_id: notification.id,
        device_token_id: device.id,
        ticket_id: ticket.id ?? null,
        status: 'sent',
        error: null,
      };
    } else {
      delivery = {
        notification_id: notification.id,
        device_token_id: device.id,
        ticket_id: ticket.id ?? null,
        status: 'failed',
        error: ticket.message ?? ticket.details?.error ?? 'Expo rejected the message',
      };
    }

    const { error } = await supabase.from('push_deliveries').insert(delivery);
    if (error) console.error('[push-dispatch] push_deliveries insert failed', error.message);
    inserted.push(delivery);
  }

  // Web Push branch: one message per browser subscription. 404/410 means the
  // subscription is gone, so the row is removed; other failures stay logged.
  let webSent = 0;
  let webFailed = 0;
  let webRemoved = 0;
  const vapid = vapidConfig();
  if (webSubscriptions.length > 0) {
    if (!vapid) {
      webFailed = webSubscriptions.length;
      console.error('[push-dispatch] web push subscriptions exist but VAPID keys are unset');
    } else {
      let vapidReady = true;
      try {
        webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
      } catch (error) {
        vapidReady = false;
        webFailed = webSubscriptions.length;
        const message = error instanceof Error ? error.message : String(error);
        console.error('[push-dispatch] invalid VAPID configuration', message);
      }
      if (vapidReady) {
        const payload = JSON.stringify({
          title: notification.title,
          body: notification.body,
          data,
          notificationId: notification.id,
          category,
          ...(badge !== undefined ? { badgeCount: badge } : {}),
        });
        for (const sub of webSubscriptions) {
          try {
            await webpush.sendNotification(
              { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
              payload,
              { TTL: 3600, urgency: category === 'system' ? 'high' : 'normal' },
            );
            webSent += 1;
          } catch (error) {
            const statusCode = (error as { statusCode?: number }).statusCode;
            if (statusCode === 404 || statusCode === 410) {
              await supabase.from('web_push_subscriptions').delete().eq('id', sub.id);
              webRemoved += 1;
            } else {
              webFailed += 1;
              const message = error instanceof Error ? error.message : String(error);
              console.error('[push-dispatch] web push failed for', sub.id, message);
            }
          }
        }
      }
    }
  }

  const sentCount = inserted.filter((row) => row.status === 'sent').length + webSent;
  const nextState = sentCount > 0 ? 'sent' : 'failed';
  await setPushState(supabase, notification.id, nextState);

  return {
    id: notification.id,
    state: nextState,
    sent: sentCount,
    failed: inserted.length - inserted.filter((row) => row.status === 'sent').length + webFailed,
    web: { sent: webSent, failed: webFailed, removed: webRemoved },
  };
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
