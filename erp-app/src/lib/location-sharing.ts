import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';

import { env } from '@/lib/env';
import { supabase } from '@/lib/supabase';

const TASK = 'gabfix-share-location';
const BOOKING_KEY = 'gabfix.sharingBookingId';
const RESULT_KEY = 'gabfix.sharingLastSend';

export type LastSend = { at: number; failure: string | null };

/** Sends one point to the API and records if it failed, so the screen can show it. */
async function sendLocation(bookingId: string, point: Location.LocationObject): Promise<void> {
  let failure: string | null = null;
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new Error('Not signed in');

    const response = await fetch(`${env.supabaseUrl}/functions/v1/api/technician/location`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bookingId,
        lat: point.coords.latitude,
        lng: point.coords.longitude,
        accuracy: point.coords.accuracy,
        heading: point.coords.heading,
        speed: point.coords.speed,
        capturedAt: new Date(point.timestamp).toISOString(),
      }),
    });
    if (!response.ok) throw new Error(`Server replied ${response.status}`);
  } catch (error) {
    failure = error instanceof Error ? error.message : 'Send failed';
  }
  await AsyncStorage.setItem(RESULT_KEY, JSON.stringify({ at: Date.now(), failure }));
}

/** The last send attempt, or null when this device has not sent yet. */
export async function getLastSend(): Promise<LastSend | null> {
  const raw = await AsyncStorage.getItem(RESULT_KEY);
  return raw ? (JSON.parse(raw) as LastSend) : null;
}

/** Sends the current position once, for the "Try again" button. */
export async function sendLocationNow(bookingId: string): Promise<LastSend | null> {
  if (Platform.OS === 'web') return null;
  try {
    const now = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    await sendLocation(bookingId, now);
  } catch {
    await AsyncStorage.setItem(
      RESULT_KEY,
      JSON.stringify({ at: Date.now(), failure: 'Getting your location' } satisfies LastSend),
    );
  }
  return getLastSend();
}

/** True when location permission (foreground) is granted. */
export async function hasLocationPermission(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  const permission = await Location.getForegroundPermissionsAsync();
  return permission.granted;
}

/**
 * Background location sender (Maps & Places §6.4). The job screen starts it when
 * the technician goes on the way; the API only accepts a ping while the booking
 * is `on_the_way`/`in_progress` and the technician is assigned, and the database
 * deletes the stored point when the job ends.
 */
// The task cannot run in a browser, and defining it there only risks import-time
// failures, so registration is native-only.
if (Platform.OS !== 'web') TaskManager.defineTask(TASK, async ({ data, error }) => {
  if (error) return;
  const bookingId = await AsyncStorage.getItem(BOOKING_KEY);
  const locations = (data as { locations?: Location.LocationObject[] } | undefined)?.locations;
  const latest = locations?.[locations.length - 1];
  if (!bookingId || !latest) return;
  await sendLocation(bookingId, latest);
});

/** True when this device already started the background task. */
export async function isLocationSharingActive(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  return Location.hasStartedLocationUpdatesAsync(TASK);
}

/**
 * Starts sharing for `bookingId`. Returns false when permission was refused so
 * the caller can explain it; the job itself can still continue.
 */
export async function startLocationSharing(bookingId: string): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  const foreground = await Location.requestForegroundPermissionsAsync();
  if (!foreground.granted) return false;
  const background = await Location.requestBackgroundPermissionsAsync();
  if (!background.granted) return false;

  await AsyncStorage.setItem(BOOKING_KEY, bookingId);
  // Send one point now so the customer sees the trip start at once.
  try {
    const now = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    await sendLocation(bookingId, now);
  } catch {
    // No fix yet: the background task sends the next one.
  }
  if (await Location.hasStartedLocationUpdatesAsync(TASK)) return true;
  await Location.startLocationUpdatesAsync(TASK, {
    accuracy: Location.Accuracy.Balanced,
    timeInterval: 10_000,
    distanceInterval: 25,
    pausesUpdatesAutomatically: false,
    foregroundService: {
      notificationTitle: 'Sharing your location',
      notificationBody: 'Your customer can see you are on the way. Sharing stops when the job ends.',
    },
  });
  return true;
}

/** Stops the sender and forgets which booking it belonged to. Safe to call twice. */
export async function stopLocationSharing(): Promise<void> {
  await AsyncStorage.removeItem(BOOKING_KEY);
  if (Platform.OS === 'web') return;
  if (await Location.hasStartedLocationUpdatesAsync(TASK)) {
    await Location.stopLocationUpdatesAsync(TASK);
  }
}
