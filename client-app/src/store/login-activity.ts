import { useSyncExternalStore } from 'react';

import { fetchLoginActivity, recordLoginEvent } from '@/lib/api/sessions';
import { hasApiBaseUrl } from '@/lib/config';
import { readAccountCache, registerAccountCacheReset, writeAccountCache } from '@/lib/account-cache';

const STORAGE_KEY = 'gabfix.login-activity.v1';
const MAX_EVENTS = 20;

export type LoginEventType = 'sign-in' | 'failed' | 'password-changed' | 'two-factor-on' | 'two-factor-off';

export type LoginEvent = {
  id: string;
  type: LoginEventType;
  atISO: string;
  deviceName?: string;
  platform?: 'android' | 'ios' | 'web';
  method?: string;
  approxLocation?: string;
  newDevice?: boolean;
};

type State = { events: LoginEvent[]; hydrated: boolean };

let state: State = { events: [], hydrated: false };
const listeners = new Set<() => void>();

const getState = () => state;
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const persist = (events: LoginEvent[]) => {
  void writeAccountCache(STORAGE_KEY, events);
};

const setEvents = (events: LoginEvent[], hydrated = true) => {
  state = { events: events.slice(0, MAX_EVENTS), hydrated };
  listeners.forEach((listener) => listener());
  persist(state.events);
};

const isEvent = (value: unknown): value is LoginEvent => {
  const item = value as LoginEvent | null;
  return Boolean(item && item.id && item.type && item.atISO);
};

/**
 * Login activity (W7). The server records sign-ins (in the auth routes) and the security
 * events the app reports, so the list survives a reinstall and covers every device. The
 * local cache stays as the offline copy and as the prototype-mode source.
 */
export async function hydrateLoginActivity(): Promise<void> {
  let events: LoginEvent[] = [];
  try {
    const parsed = await readAccountCache<unknown>(STORAGE_KEY);
    if (Array.isArray(parsed)) events = parsed.filter(isEvent).slice(0, MAX_EVENTS);
  } catch {
    events = [];
  }
  state = { events, hydrated: true };
  listeners.forEach((listener) => listener());

  // Refresh from the server in the background so startup is not blocked by the network.
  if (hasApiBaseUrl) {
    void (async () => {
      try {
        const remote = await fetchLoginActivity(MAX_EVENTS);
        setEvents(
          remote.map((event) => ({
            id: event.id,
            type: event.type,
            atISO: event.atISO,
            deviceName: event.deviceName,
            platform: event.platform,
            method: event.method,
            approxLocation: event.approxLocation,
            newDevice: event.newDevice,
          })),
        );
      } catch {
        // Offline or signed out: keep the cached copy.
      }
    })();
  }
}

const resetLoginActivity = () => {
  state = { events: [], hydrated: false };
  listeners.forEach((listener) => listener());
};

registerAccountCacheReset(resetLoginActivity);

/** Shows the change immediately, then lets the server be the record. */
export function addLoginEvent(event: LoginEvent): void {
  setEvents([event, ...state.events]);
  if (!hasApiBaseUrl || event.type === 'sign-in' || event.type === 'failed') return;
  void recordLoginEvent(event.type, event.method)
    .then(() => hydrateLoginActivity())
    .catch(() => {
      // The optimistic entry stays; a later refresh reconciles it.
    });
}

export function useLoginActivity(): LoginEvent[] {
  return useSyncExternalStore(subscribe, getState, getState).events;
}

export function useLoginActivityHydrated(): boolean {
  return useSyncExternalStore(subscribe, getState, getState).hydrated;
}
