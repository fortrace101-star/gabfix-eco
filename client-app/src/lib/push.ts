import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { Platform } from 'react-native';

import { registerDeviceToken } from '@/lib/api/push';
import { getNotifications } from '@/lib/native-module';
import { addNotification, type NotificationKind } from '@/store/notifications';

export type PushPermission = 'granted' | 'undetermined' | 'denied' | 'unsupported';

let handlerConfigured = false;

/**
 * Returns the notifications module with the foreground handler installed. The
 * handler is required on Android/iOS: without it Expo drops pushes that arrive
 * while the app is open. It mirrors the staff app so banners still show.
 */
function notifications() {
  const Notifications = getNotifications();
  if (!Notifications) return null;
  if (!handlerConfigured) {
    try {
      Notifications.setNotificationHandler({
        handleNotification: async () => ({
          shouldShowBanner: true,
          shouldShowList: true,
          shouldPlaySound: true,
          shouldSetBadge: false,
        }),
      });
      handlerConfigured = true;
    } catch {
      // A build without the handler still gets background pushes.
    }
  }
  return Notifications;
}

export async function getPushPermission(): Promise<PushPermission> {
  if (Platform.OS === 'web') return 'unsupported';
  const Notifications = notifications();
  if (!Notifications) return 'unsupported';
  try {
    const current = await Notifications.getPermissionsAsync();
    if (current.granted || (current as { ios?: { status?: number } }).ios?.status === 3) {
      return 'granted';
    }
    return current.canAskAgain ? 'undetermined' : 'denied';
  } catch {
    return 'undetermined';
  }
}

export async function ensureAndroidChannels(): Promise<void> {
  if (Platform.OS !== 'android') return;
  const Notifications = notifications();
  if (!Notifications) return;
  try {
    // `push-dispatch` sends booking, payment and security pushes on `critical`
    // and system/promo pushes on `updates`. On Android 8+ a push whose channel
    // does not exist is dropped, so every channel the server uses must exist
    // on the handset before the first push arrives.
    await Notifications.setNotificationChannelAsync('critical', {
      name: 'Booking, payment and security',
      importance: Notifications.AndroidImportance.HIGH,
    });
    await Notifications.setNotificationChannelAsync('updates', {
      name: 'Updates',
      importance: Notifications.AndroidImportance.DEFAULT,
    });
    await Notifications.setNotificationChannelAsync('routine', {
      name: 'Reminders',
      importance: Notifications.AndroidImportance.DEFAULT,
    });
    await Notifications.setNotificationChannelAsync('promotions', {
      name: 'News and offers',
      importance: Notifications.AndroidImportance.LOW,
    });
  } catch {
    // Best-effort.
  }
}

export async function requestPushPermission(): Promise<PushPermission> {
  if (Platform.OS === 'web') return 'unsupported';
  const Notifications = notifications();
  if (!Notifications) return 'unsupported';
  try {
    await ensureAndroidChannels();
    const next = await Notifications.requestPermissionsAsync();
    if (next.granted) return 'granted';
    return next.canAskAgain ? 'undetermined' : 'denied';
  } catch {
    return 'denied';
  }
}

/** P14 pre-prompt snooze: “Not now” stops the card for 30 days (S1 4.2.4). */
const PRE_PROMPT_SNOOZE_KEY = 'gabfix.pushPromptSnoozeUntil';
const PRE_PROMPT_SNOOZE_DAYS = 30;

/** True only while the OS permission can still be asked and the card is not snoozed. */
export async function shouldShowPushPrePrompt(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  if ((await getPushPermission()) !== 'undetermined') return false;
  try {
    const raw = await AsyncStorage.getItem(PRE_PROMPT_SNOOZE_KEY);
    if (!raw) return true;
    const until = Number(raw);
    return !Number.isFinite(until) || until <= Date.now();
  } catch {
    return true;
  }
}

export async function snoozePushPrePrompt(): Promise<void> {
  const until = Date.now() + PRE_PROMPT_SNOOZE_DAYS * 24 * 60 * 60 * 1000;
  try {
    await AsyncStorage.setItem(PRE_PROMPT_SNOOZE_KEY, String(until));
  } catch {
    // Best-effort: the card simply shows again on the next booking.
  }
}

let syncedToken: string | null = null;

/**
 * Registers the device once per launch and once per token change. Permission is
 * asked elsewhere (the booking flow); this only sends a token the OS already
 * granted, and failures retry on the next launch or foreground.
 */
export async function syncPushToken(): Promise<string | null> {
  // Create the Android channels on every launch, not only when the permission
  // prompt runs: a permission granted later in Settings would otherwise leave
  // the handset without the channel the server targets.
  await ensureAndroidChannels();
  if ((await getPushPermission()) !== 'granted') return null;
  const token = await registerPushToken();
  if (!token || token === syncedToken) return token;
  try {
    await registerDeviceToken(token);
    syncedToken = token;
  } catch {
    // The next launch retries; push is never allowed to block the app.
  }
  return token;
}

/**
 * Sets the launcher icon badge to the unread notifications count. iOS always
 * honours it; Android shows it on launchers that support icon badges.
 */
export async function setAppBadgeCount(count: number): Promise<void> {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return;
  const Notifications = notifications();
  if (!Notifications) return;
  try {
    const next = Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
    await Notifications.setBadgeCountAsync(next);
  } catch {
    // Some launchers and builds do not support icon badges; ignore.
  }
}

/**
 * Where a customer push should open inside the app. Covers the event types
 * sent by `push-dispatch` (booking, chat, quote, support, inspection).
 */
/** Adds the page section a push or row points at to a route. */
export function withSection(route: string, section?: string): string {
  if (!section) return route;
  const separator = route.includes('?') ? '&' : '?';
  return `${route}${separator}section=${encodeURIComponent(section)}`;
}

export function routeForPushData(data: unknown): string {
  const record = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const type = typeof record.type === 'string' ? record.type : '';
  if (type === 'chat' && typeof record.threadId === 'string' && record.threadId) {
    return `/chat/${record.threadId}`;
  }
  if (type === 'quote' && typeof record.quoteId === 'string' && record.quoteId) {
    return `/quote/${record.quoteId}`;
  }
  if (type.startsWith('support') && typeof record.conversationId === 'string' && record.conversationId) {
    // A support conversation is a chat, not a ticket: it opens in Messages.
    return '/chat/support';
  }
  if (typeof record.ticketId === 'string' && record.ticketId) {
    return `/help/tickets/${record.ticketId}`;
  }
  if (typeof record.bookingId === 'string' && record.bookingId) {
    return `/booking/${record.bookingId}`;
  }
  return '/notifications';
}


function kindForPushData(data: Record<string, unknown>): NotificationKind {
  const type = typeof data.type === 'string' ? data.type : '';
  const category = typeof data.category === 'string' ? data.category : '';
  if (type.startsWith('payment') || category === 'payment') return 'payment';
  if (type === 'promo' || category === 'promo') return 'promo';
  if (type === 'system' || category === 'system') return 'system';
  if (type.startsWith('support')) return 'system';
  return 'booking';
}

type NotificationResponseLike = {
  notification: {
    request: {
      identifier: string;
      content: { data?: unknown };
    };
  };
};

/**
 * Push-to-app bridge: a push that lands while the app is open is added to the
 * notifications drawer (unless chat, which the Messages tab handles), and a
 * tap opens the matching screen (booking, chat, quote, support ticket).
 */
export function installNotificationBridge(): () => void {
  const Notifications = notifications();
  if (!Notifications) return () => undefined;
  try {
    const received = Notifications.addNotificationReceivedListener((notification) => {
      const content = notification.request.content;
      const data = (content.data ?? {}) as Record<string, unknown>;
      const type = typeof data.type === 'string' ? data.type : '';
      if (type === 'chat') return;
      const id =
        typeof data.notificationId === 'string' && data.notificationId
          ? data.notificationId
          : notification.request.identifier;
      addNotification({
        id,
        kind: kindForPushData(data),
        title: content.title ?? 'Gabfix',
        body: content.body ?? '',
        createdAtISO: new Date().toISOString(),
        href: routeForPushData(data),
        // The section the push points at, so the notifications list can scroll
        // to the same part of the page when the row is tapped.
        section: typeof data.section === 'string' ? data.section : undefined,
      });
    });

    const handled = new Set<string>();
    const open = (response: NotificationResponseLike) => {
      const identifier = response.notification.request.identifier;
      if (handled.has(identifier)) return;
      handled.add(identifier);
      const data = (response.notification.request.content.data ?? {}) as Record<string, unknown>;
      const section = typeof data.section === 'string' ? data.section : undefined;
      router.push(withSection(routeForPushData(data), section) as never);
    };

    const response = Notifications.addNotificationResponseReceivedListener((event) => {
      open(event as unknown as NotificationResponseLike);
    });

    void Notifications.getLastNotificationResponseAsync()
      .then((event) => {
        if (event) open(event as unknown as NotificationResponseLike);
      })
      .catch(() => undefined);

    return () => {
      received.remove();
      response.remove();
    };
  } catch {
    return () => undefined;
  }
}

export async function registerPushToken(): Promise<string | null> {
  if (Platform.OS === 'web') return null;
  const Notifications = notifications();
  if (!Notifications) return null;
  const projectId =
    (Constants.expoConfig?.extra?.eas as { projectId?: string } | undefined)?.projectId ??
    (Constants.easConfig as { projectId?: string } | undefined)?.projectId;
  if (!projectId) return null;
  try {
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
    return data;
  } catch {
    return null;
  }
}
