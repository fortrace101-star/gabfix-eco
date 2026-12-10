import Constants from 'expo-constants';
import { router } from 'expo-router';
import { Platform } from 'react-native';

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
 * Registers this handset against the signed-in profile so chat pushes reach the
 * technician when the app is closed. Best effort: a denied permission or an Expo
 * outage must not block sign-in.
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
    }

    const current = await Notifications.getPermissionsAsync();
    let granted = current.granted;
    if (!granted && current.canAskAgain) {
      granted = (await Notifications.requestPermissionsAsync()).granted;
    }
    if (!granted) return;

    const projectId =
      (Constants.expoConfig?.extra?.eas as { projectId?: string } | undefined)?.projectId ??
      (Constants.easConfig as { projectId?: string } | undefined)?.projectId;
    if (!projectId) return;

    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    if (!token || token === syncedToken) return;

    const { error } = await supabase.from('device_tokens').upsert(
      {
        user_id: userId,
        expo_push_token: token,
        platform: Platform.OS,
        last_seen_at: new Date().toISOString(),
      },
      { onConflict: 'expo_push_token' },
    );
    if (!error) syncedToken = token;
  } catch {
    // The next launch retries; push is never allowed to block the app.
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
