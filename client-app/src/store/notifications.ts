import { useSyncExternalStore } from 'react';

import { readAccountCache, registerAccountCacheReset, writeAccountCache } from '@/lib/account-cache';
import {
  fetchServerNotifications,
  markServerNotificationRead,
  markServerNotificationsRead,
} from '@/lib/api/notifications';
import { decideInApp } from '@/lib/notify-policy';
import { notificationFromServerRow } from '@/lib/notification-routes';
import { getProfileSettings } from '@/store/profile-settings';

const STORAGE_KEY = 'gabfix.notifications.v1';

export type NotificationKind = 'booking' | 'reminder' | 'payment' | 'system' | 'security' | 'promo';

export type AppNotification = {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  createdAtISO: string;
  read: boolean;
  /** In-app destination, for example `/booking/GBX-12345`. */
  href?: string;
  /** Page section a push or row points at (a quote, a payment, a thread). */
  section?: string;
};

type NotificationsState = {
  notifications: AppNotification[];
  hydrated: boolean;
};

const hoursAgo = (hours: number): string =>
  new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();

const seedNotifications = (): AppNotification[] => [
  {
    id: 'welcome',
    kind: 'system',
    title: 'Welcome to Gabfix',
    body: 'Book a clean, follow every update and reach support from one place.',
    createdAtISO: hoursAgo(1),
    read: false,
  },
];

let state: NotificationsState = {
  notifications: seedNotifications(),
  hydrated: false,
};

const listeners = new Set<() => void>();

const getState = () => state;

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const persist = (notifications: AppNotification[]) => {
  void writeAccountCache(STORAGE_KEY, notifications);
};

const setNotifications = (notifications: AppNotification[]) => {
  state = { ...state, notifications };
  listeners.forEach((listener) => listener());
  persist(notifications);
};

const kinds: NotificationKind[] = ['booking', 'reminder', 'payment', 'system', 'security', 'promo'];

const isNotification = (value: unknown): value is AppNotification => {
  const item = value as AppNotification | null;
  return Boolean(
    item &&
      item.id &&
      item.title &&
      item.body &&
      item.createdAtISO &&
      kinds.includes(item.kind) &&
      typeof item.read === 'boolean',
  );
};

/** Called once at boot and when the active account changes. */
export async function hydrateNotifications(): Promise<void> {
  let notifications = seedNotifications();
  try {
    const parsed = await readAccountCache<unknown>(STORAGE_KEY);
    if (Array.isArray(parsed)) {
      // Older builds kept read rows; the drawer now holds unread items only.
      notifications = parsed.filter(isNotification).filter((item) => !item.read);
    }
  } catch {
    notifications = seedNotifications();
  }
  state = { notifications, hydrated: true };
  listeners.forEach((listener) => listener());
}

/**
 * Loads the customer's durable alerts from the server. The same rows feed the
 * push pipeline, so an alert that arrived while the app was closed still shows
 * in the drawer and counts toward the bell badge. Only unread rows are kept,
 * matching the drawer rule; a row read on another device drops out.
 */
export async function syncNotifications(): Promise<void> {
  try {
    const rows = await fetchServerNotifications();
    const notifications = rows.map(notificationFromServerRow).filter((item) => !item.read);
    state = { notifications, hydrated: true };
    listeners.forEach((listener) => listener());
    persist(notifications);
  } catch {
    // Offline or not signed in: keep whatever the cache already holds.
    if (!state.hydrated) {
      state = { ...state, hydrated: true };
      listeners.forEach((listener) => listener());
    }
  }
}

const resetNotifications = () => {
  state = { notifications: seedNotifications(), hydrated: false };
  listeners.forEach((listener) => listener());
};

registerAccountCacheReset(resetNotifications);

/** Adds one notification, replacing an existing entry with the same id. */
export function addNotification(notification: Omit<AppNotification, 'read'> & { read?: boolean }): void {
  const next: AppNotification = { read: false, ...notification };
  if (decideInApp(next.kind, getProfileSettings().notifications) === 'skip') return;
  const exists = state.notifications.some((item) => item.id === next.id);
  const notifications = exists
    ? state.notifications.map((item) => (item.id === next.id ? next : item))
    : [next, ...state.notifications];
  setNotifications(notifications);
}

/** Only UUID ids come from the server; local rows (seed, push ids) have none. */
const isServerNotificationId = (id: string): boolean =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

/**
 * A read notification leaves the drawer and is marked read on the server. Rows
 * with a local-only id (the seed row, push items) have no server counterpart,
 * so they are only removed locally.
 */
export function markNotificationRead(id: string): void {
  if (!state.notifications.some((item) => item.id === id)) return;
  setNotifications(state.notifications.filter((item) => item.id !== id));
  if (isServerNotificationId(id)) {
    void markServerNotificationRead(id).catch(() => undefined);
  }
}

/** "Mark all as read" clears the drawer and the server rows in one step. */
export function markAllNotificationsRead(): void {
  if (!state.notifications.length) return;
  const ids = state.notifications.map((item) => item.id).filter(isServerNotificationId);
  setNotifications([]);
  if (ids.length) {
    void markServerNotificationsRead(ids).catch(() => undefined);
  }
}

export function useNotifications(): AppNotification[] {
  return useSyncExternalStore(subscribe, getState, getState).notifications;
}

export function useNotificationsHydrated(): boolean {
  return useSyncExternalStore(subscribe, getState, getState).hydrated;
}

export function useUnreadNotificationCount(): number {
  return useSyncExternalStore(
    subscribe,
    () => getState().notifications.filter((item) => !item.read).length,
    () => getState().notifications.filter((item) => !item.read).length,
  );
}
