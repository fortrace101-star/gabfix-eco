import { apiRequest } from '@/lib/api/client';
import { getDeviceInfo } from '@/lib/device';

/** A device the customer still has signed in (server record, W7). */
export type RemoteSession = {
  id: string;
  deviceId: string;
  name: string;
  platform: 'android' | 'ios' | 'web';
  osVersion?: string;
  appVersion?: string;
  approxLocation?: string;
  signedInAtISO: string;
  lastUsedAtISO: string;
};

export type LoginEventType =
  | 'sign-in'
  | 'failed'
  | 'password-changed'
  | 'two-factor-on'
  | 'two-factor-off';

export type RemoteLoginEvent = {
  id: string;
  type: LoginEventType;
  atISO: string;
  method?: string;
  deviceName?: string;
  platform?: 'android' | 'ios' | 'web';
  deviceId?: string;
  approxLocation?: string;
  newDevice?: boolean;
};

/** Registers this handset (or refreshes its last-used stamp). Called on every launch. */
export async function registerDeviceSession(): Promise<RemoteSession | null> {
  const info = await getDeviceInfo();
  const { session } = await apiRequest<{ session: RemoteSession }>('/sessions', {
    method: 'POST',
    body: {
      deviceId: info.deviceId,
      name: info.name,
      platform: info.platform,
      osVersion: info.osVersion,
      appVersion: info.appVersion,
    },
  });
  return session ?? null;
}

export async function fetchDeviceSessions(): Promise<RemoteSession[]> {
  const { sessions } = await apiRequest<{ sessions: RemoteSession[] }>('/sessions');
  return sessions ?? [];
}

export async function signOutRemoteDevice(id: string): Promise<void> {
  await apiRequest<{ signedOut: boolean }>(`/sessions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

/** Signs out every other device, keeping this one. Returns how many were signed out. */
export async function signOutOtherDevices(): Promise<number> {
  const info = await getDeviceInfo();
  const { signedOut } = await apiRequest<{ signedOut: number }>('/sessions/sign-out-others', {
    method: 'POST',
    body: { deviceId: info.deviceId },
  });
  return Number(signedOut ?? 0);
}

export async function fetchLoginActivity(limit = 20): Promise<RemoteLoginEvent[]> {
  const { events } = await apiRequest<{ events: RemoteLoginEvent[] }>(
    `/login-activity?limit=${limit}`,
  );
  return events ?? [];
}

/** Reports a password or two-factor change; sign-ins are recorded by the auth routes. */
export async function recordLoginEvent(
  kind: Exclude<LoginEventType, 'sign-in' | 'failed'>,
  method?: string,
): Promise<void> {
  await apiRequest<{ recorded: boolean }>('/login-activity', {
    method: 'POST',
    body: { kind, method },
  });
}
