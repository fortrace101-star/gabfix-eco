import Constants from 'expo-constants';
import { router } from 'expo-router';
import { Platform } from 'react-native';

import { env } from './env';
import { playMessageSound } from './message-sound';
import { getNotifications, type NotificationsModule } from './native-module';
import { supabase } from './supabase';

// Which account this handset is registered for. A module-level token alone let a
// second account on the same phone skip registration, so the old account kept
// receiving pushes on that handset.
let registered: { userId: string; token: string } | null = null;
let handlerConfigured = false;

function notifications(): NotificationsModule | null {
  const Notifications = getNotifications();
  if (!Notifications) return null;
  if (!handlerConfigured) {
    // A message that lands while the app is open still shows as a banner.
    Notifications.setNotificationHandler({
      handleNotification: async (notification) => {
        const data = notification.request.content.data as { type?: unknown } | undefined;
        // Chat keeps its own in-app chime; every other category plays the alert
        // sound here so a booking update is not a silent banner.
        if (data?.type !== 'chat') playMessageSound();
        return {
          shouldShowBanner: true,
          shouldShowList: true,
          shouldPlaySound: false,
          shouldSetBadge: false,
        };
      },
    });
    handlerConfigured = true;
  }
  return Notifications;
}

/**
 * Registers this handset against the signed-in profile so job and chat pushes
 * reach the technician when the app is closed. The server resolves the profile
 * from the session. Best effort: a denied permission or an Expo outage must not
 * block sign-in.
 */
export async function syncPushToken(userId: string): Promise<void> {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return;
  try {
    const Notifications = notifications();
    if (!Notifications) return;

    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('critical', {
        name: 'Chat and job updates',
        // AndroidImportance.HIGH; the value is stable in expo-notifications.
        importance: 6,
      });
      // Lower-importance channel for non-urgent events (promo, system, FYIs) so
      // staff can mute noise without muting assignments. Channel ids are fixed
      // once a build ships.
      await Notifications.setNotificationChannelAsync('updates', {
        name: 'Updates',
        importance: 4,
      });
    }

    const current = await Notifications.getPermissionsAsync();
    let granted = current.granted;
    if (!granted && current.canAskAgain) {
      granted = (await Notifications.requestPermissionsAsync()).granted;
    }
    if (!granted) {
      // Android 13+ refuses outright when the manifest lacks POST_NOTIFICATIONS,
      // which is exactly how the staff app used to ship: no prompt, no token, no
      // pushes, and nothing in the logs to show why.
      console.warn('[push] notification permission not granted; skipping token registration');
      return;
    }

    const projectId =
      (Constants.expoConfig?.extra?.eas as { projectId?: string } | undefined)?.projectId ??
      (Constants.easConfig as { projectId?: string } | undefined)?.projectId;
    if (!projectId) return;

    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    if (!token) return;
    if (registered?.userId === userId && registered.token === token) return;

    // The RPC reassigns a token held by a previous account on this handset; the
    // direct upsert failed against that row and left the device unregistered.
    const { error } = await supabase.rpc('register_device_token', {
      p_token: token,
      p_platform: Platform.OS,
    });
    let ok = !error;
    if (error) {
      // A project that has not applied the register_device_token migration has
      // no RPC. The API route writes the same row, so a staff phone still gets
      // its job pushes.
      ok = await registerViaApi(token, Platform.OS);
      if (!ok) {
        console.warn('[push] device token registration failed:', error.message);
        return;
      }
    }
    registered = { userId, token };
  } catch (error) {
    // The next launch (or foreground) retries; push never blocks the app.
    console.warn('[push] push setup failed:', error instanceof Error ? error.message : error);
  }
}

/**
 * Sets the launcher icon badge to the unread Alerts count. iOS always honours
 * it; Android shows it on launchers that support icon badges. Best effort.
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
 * Removes this handset from the signed-in profile. Call before `auth.signOut()`
 * while the session is still valid so a shared phone stops receiving the old
 * account's pushes.
 */
export async function clearPushToken(): Promise<void> {
  const token = registered?.token;
  registered = null;
  if (!token) return;
  try {
    await supabase.rpc('unregister_device_token', { p_token: token });
  } catch {
    // Sign-out must still succeed if the RPC is unavailable.
  }
}

/** Fallback writer for a project without the `register_device_token` RPC. */
async function registerViaApi(token: string, platform: 'ios' | 'android'): Promise<boolean> {
  try {
    const { data } = await supabase.auth.getSession();
    const accessToken = data.session?.access_token;
    if (!accessToken) return false;
    const response = await fetch(`${env.supabaseUrl}/functions/v1/api/device-tokens`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ token, platform }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export type PushPermission = 'granted' | 'denied' | 'undetermined' | 'unavailable';

/** Current OS notification permission, for the Alerts screen banner. */
export async function getPushPermission(): Promise<PushPermission> {
  const Notifications = notifications();
  if (!Notifications) return 'unavailable';
  try {
    const current = await Notifications.getPermissionsAsync();
    if (current.granted) return 'granted';
    return current.canAskAgain ? 'undetermined' : 'denied';
  } catch {
    return 'unavailable';
  }
}

/**
 * Where a notification row or push payload should open. Reads `data.route`
 * (written by the backend triggers), falls back to `bookingId`, then to the
 * Alerts list.
 */
export function routeForNotificationData(data: unknown): string {
  if (data && typeof data === 'object') {
    const record = data as Record<string, unknown>;
    if (typeof record.route === 'string' && record.route.startsWith('/')) return record.route;
    const type = typeof record.type === 'string' ? record.type : '';
    if (type === 'cash' || type === 'cash_dispute') return '/cash';
    if (type === 'laundry') return '/laundry';
    if (type === 'inspection') {
      const inspectionId = record.inspectionId;
      return typeof inspectionId === 'string' && inspectionId
        ? `/inspections/${inspectionId}`
        : '/inspections';
    }
    const bookingId = record.bookingId;
    if (
      typeof bookingId === 'string' &&
      bookingId &&
      (type === 'booking' || type === 'assignment' || type === 'quote' || type === '')
    ) {
      return `/jobs/${bookingId}`;
    }
  }
  return '/notifications';
}

const handledNotificationIds = new Set<string>();

function openNotification(data: unknown): void {
  const notificationId =
    data && typeof data === 'object' ? (data as { notificationId?: unknown }).notificationId : undefined;
  if (typeof notificationId === 'string' && notificationId) {
    void supabase
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('id', notificationId)
      .is('read_at', null)
      .then(() => undefined);
  }
  const route = routeForNotificationData(data);
  router.push(route as never);
}

/**
 * Opens the right screen when the staff member taps a push. Handles both a tap
 * while the app is running and the tap that cold-started it, once per
 * notification so re-renders do not navigate twice. Best effort only.
 */
export function installNotificationTapHandler(): (() => void) | undefined {
  const Notifications = notifications();
  if (!Notifications) return undefined;
  try {
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      const identifier = response.notification.request.identifier;
      if (handledNotificationIds.has(identifier)) return;
      handledNotificationIds.add(identifier);
      openNotification(response.notification.request.content.data);
    });

    void Notifications.getLastNotificationResponseAsync()
      .then((response) => {
        if (!response) return;
        const identifier = response.notification.request.identifier;
        if (handledNotificationIds.has(identifier)) return;
        handledNotificationIds.add(identifier);
        openNotification(response.notification.request.content.data);
      })
      .catch(() => undefined);

    return () => subscription.remove();
  } catch {
    return undefined;
  }
}
