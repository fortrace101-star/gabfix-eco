import Constants from 'expo-constants';
import { router } from 'expo-router';
import { Platform } from 'react-native';

import { env } from './env';
import { getNotifications, type NotificationsModule } from './native-module';
import { supabase } from './supabase';

let syncedToken: string | null = null;
let handlerConfigured = false;

function notifications(): NotificationsModule | null {
  const Notifications = getNotifications();
  if (!Notifications) return null;
  if (!handlerConfigured) {
    // A message that lands while the app is open still shows as a banner.
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        // The in-app chime plays instead, so a foreground push does not double up.
        shouldPlaySound: false,
        shouldSetBadge: false,
      }),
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
export async function syncPushToken(): Promise<void> {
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
    if (!token || token === syncedToken) return;

    // The RPC reassigns a token held by a previous account on this handset; the
    // direct upsert failed against that row and left the device unregistered.
    const { error } = await supabase.rpc('register_device_token', {
      p_token: token,
      p_platform: Platform.OS,
    });
    let registered = !error;
    if (error) {
      // A project that has not applied the register_device_token migration has
      // no RPC. The API route writes the same row, so a staff phone still gets
      // its job pushes.
      registered = await registerViaApi(token, Platform.OS);
      if (!registered) {
        console.warn('[push] device token registration failed:', error.message);
        return;
      }
    }
    syncedToken = token;
  } catch (error) {
    // The next launch (or foreground) retries; push never blocks the app.
    console.warn('[push] push setup failed:', error instanceof Error ? error.message : error);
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

const handledNotificationIds = new Set<string>();

function openBookingFromNotificationData(data: unknown): boolean {
  if (!data || typeof data !== 'object') return false;
  const bookingId = (data as { bookingId?: unknown }).bookingId;
  if (typeof bookingId !== 'string' || !bookingId) return false;
  router.push(`/jobs/${bookingId}` as never);
  return true;
}

/**
 * Opens the assigned job when the technician taps an assignment push. Handles
 * both a tap while the app is running and the tap that cold-started it, once
 * per notification so re-renders do not navigate twice. Best effort only.
 */
export function installNotificationTapHandler(): (() => void) | undefined {
  const Notifications = notifications();
  if (!Notifications) return undefined;
  try {
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      const identifier = response.notification.request.identifier;
      if (handledNotificationIds.has(identifier)) return;
      handledNotificationIds.add(identifier);
      openBookingFromNotificationData(response.notification.request.content.data);
    });

    void Notifications.getLastNotificationResponseAsync()
      .then((response) => {
        if (!response) return;
        const identifier = response.notification.request.identifier;
        if (handledNotificationIds.has(identifier)) return;
        handledNotificationIds.add(identifier);
        openBookingFromNotificationData(response.notification.request.content.data);
      })
      .catch(() => undefined);

    return () => subscription.remove();
  } catch {
    return undefined;
  }
}
