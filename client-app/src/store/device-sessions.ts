import { useSyncExternalStore } from 'react';

import {
  fetchDeviceSessions,
  registerDeviceSession,
  signOutOtherDevices as signOutOthersOnServer,
  signOutRemoteDevice,
} from '@/lib/api/sessions';
import { hasApiBaseUrl } from '@/lib/config';
import { getDeviceInfo } from '@/lib/device';

/**
 * Devices and sessions (W7). The server keeps one `device_sessions` row per
 * (customer, device); this store reads it and signs devices out through the API, so a
 * phone signed out here is refused on its next call. The screen used to list this handset
 * plus a fabricated "Sample device" and never told the server anything.
 */
export type DeviceSession = {
  id: string;
  deviceId: string;
  name: string;
  platform: 'android' | 'ios' | 'web';
  osVersion?: string;
  appVersion?: string;
  approxLocation?: string;
  signedInAtISO: string;
  lastUsedAtISO: string;
  current: boolean;
};

type Status = 'idle' | 'loading' | 'ready' | 'error';
type State = { sessions: DeviceSession[]; status: Status; loadedAt?: number };

let state: State = { sessions: [], status: 'idle' };
const listeners = new Set<() => void>();

const getState = () => state;
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const setState = (next: State) => {
  state = next;
  listeners.forEach((listener) => listener());
};

/** Prototype mode: no API configured, so only this handset is known. */
const localCurrent = async (): Promise<DeviceSession> => {
  const info = await getDeviceInfo();
  const now = new Date().toISOString();
  return {
    id: `local-${info.deviceId}`,
    deviceId: info.deviceId,
    name: info.name,
    platform: info.platform,
    osVersion: info.osVersion,
    appVersion: info.appVersion,
    signedInAtISO: now,
    lastUsedAtISO: now,
    current: true,
  };
};

export async function refreshDeviceSessions(force = false): Promise<void> {
  if (!force && state.status === 'loading') return;
  if (!force && state.status === 'ready' && state.loadedAt && Date.now() - state.loadedAt < 60_000) {
    return;
  }
  setState({ ...state, status: state.sessions.length ? 'ready' : 'loading' });
  try {
    if (!hasApiBaseUrl) {
      setState({ sessions: [await localCurrent()], status: 'ready', loadedAt: Date.now() });
      return;
    }

    const info = await getDeviceInfo();
    // Registers on first launch/sign-in and refreshes the last-used stamp.
    // If registration fails (offline/expired), still read the list below.
    try {
      await registerDeviceSession();
    } catch {
      // continue to fetch
    }
    const rows = await fetchDeviceSessions();
    const sessions: DeviceSession[] = rows.map((row) => ({
      ...row,
      current: row.deviceId === info.deviceId,
    }));
    // A handset that has not registered yet (first launch after this update) still shows.
    if (!sessions.some((row) => row.current)) sessions.unshift(await localCurrent());
    setState({ sessions, status: 'ready', loadedAt: Date.now() });
  } catch {
    setState({ ...state, status: 'error' });
  }
}

/** Forget cached sessions when the signed-in account changes. */
export function resetDeviceSessions(): void {
  state = { sessions: [], status: 'idle' };
  listeners.forEach((listener) => listener());
}

export async function signOutDevice(id: string): Promise<boolean> {
  const target = state.sessions.find((session) => session.id === id);
  if (!target || target.current) return false;

  if (hasApiBaseUrl && !id.startsWith('local-')) {
    try {
      await signOutRemoteDevice(id);
    } catch {
      return false;
    }
  }
  setState({ ...state, sessions: state.sessions.filter((session) => session.id !== id) });
  return true;
}

export async function signOutOtherDevices(): Promise<number> {
  const others = state.sessions.filter((session) => !session.current);
  if (others.length === 0) return 0;

  if (hasApiBaseUrl) {
    try {
      const signedOut = await signOutOthersOnServer();
      setState({ ...state, sessions: state.sessions.filter((session) => session.current) });
      return signedOut;
    } catch {
      return 0;
    }
  }
  setState({ ...state, sessions: state.sessions.filter((session) => session.current) });
  return others.length;
}

export function useDeviceSessionsState(): State {
  return useSyncExternalStore(subscribe, getState, getState);
}
