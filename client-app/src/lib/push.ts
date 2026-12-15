import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { registerDeviceToken } from '@/lib/api/push';
import { getNotifications } from '@/lib/native-module';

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
