import { apiRequest } from './client';

export type ServerNotificationRow = {
  id: string;
  title: string;
  body: string;
  type: string;
  category?: string | null;
  data?: Record<string, unknown> | null;
  read_at: string | null;
  created_at: string;
};

/** The customer's durable alerts (chat rows are left out by the API). */
export async function fetchServerNotifications(): Promise<ServerNotificationRow[]> {
  const response = await apiRequest<{ notifications: ServerNotificationRow[] }>('/notifications');
  return response.notifications ?? [];
}

/** Marks one alert read on the server so it does not come back on the next sync. */
export async function markServerNotificationRead(id: string): Promise<void> {
  await apiRequest(`/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' });
}

/** Marks the given alerts read in one request. */
export async function markServerNotificationsRead(ids: string[]): Promise<void> {
  if (!ids.length) return;
  await apiRequest('/notifications/mark-all-read', { method: 'POST', body: { ids } });
}

/** Server copy of the push switches; `push-dispatch` reads this row. */
export type ServerNotificationPreferences = {
  push_enabled: boolean;
  booking_updates: boolean;
  payment_updates: boolean;
  promotions: boolean;
  quiet_hours_enabled: boolean;
  quiet_start: string;
  quiet_end: string;
};

export async function fetchServerNotificationPreferences(): Promise<ServerNotificationPreferences | null> {
  const response = await apiRequest<{ preferences: ServerNotificationPreferences | null }>(
    '/notification-preferences',
  );
  return response.preferences ?? null;
}

export async function saveServerNotificationPreferences(
  preferences: ServerNotificationPreferences,
): Promise<void> {
  await apiRequest('/notification-preferences', { method: 'PUT', body: preferences });
}

