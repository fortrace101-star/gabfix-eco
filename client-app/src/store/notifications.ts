import { useSyncExternalStore } from 'react';

import { readAccountCache, registerAccountCacheReset, writeAccountCache } from '@/lib/account-cache';
import { decideInApp } from '@/lib/notify-policy';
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

/**
 * A read notification leaves the drawer. The app no longer keeps read rows
 * around, so the list only ever holds what still needs the customer's attention.
 */
export function markNotificationRead(id: string): void {
  if (!state.notifications.some((item) => item.id === id)) return;
  setNotifications(state.notifications.filter((item) => item.id !== id));
}

/** "Mark all as read" clears the drawer in one step. */
export function markAllNotificationsRead(): void {
  if (!state.notifications.length) return;
  setNotifications([]);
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
