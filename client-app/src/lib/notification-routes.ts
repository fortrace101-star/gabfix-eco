import type { AppNotification, NotificationKind } from '@/store/notifications';

/** Adds the page section a push or server row points at to a route. */
export function withSection(route: string, section?: string): string {
  if (!section) return route;
  const separator = route.includes('?') ? '&' : '?';
  return `${route}${separator}section=${encodeURIComponent(section)}`;
}

/**
 * Where a customer push or server notification should open inside the app.
 * Covers the event types sent by `push-dispatch` (booking, chat, quote, support,
 * inspection). The server route `/jobs/<id>` is for the staff app, so the
 * customer route is built from the ids in the payload instead.
 */
export function routeForPushData(data: unknown): string {
  const record = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const type = typeof record.type === 'string' ? record.type : '';
  if (type === 'chat' && typeof record.threadId === 'string' && record.threadId) {
    return `/chat/${record.threadId}`;
  }
  if (type === 'quote' && typeof record.quoteId === 'string' && record.quoteId) {
    return `/quote/${record.quoteId}`;
  }
  if (type.startsWith('support') && typeof record.conversationId === 'string' && record.conversationId) {
    // A support conversation is a chat, not a ticket: it opens in Messages.
    return '/chat/support';
  }
  if (typeof record.ticketId === 'string' && record.ticketId) {
    return `/help/tickets/${record.ticketId}`;
  }
  // The app saves bookings under their reference; the UUID is only a fallback.
  if (typeof record.reference === 'string' && record.reference) {
    return `/booking/${record.reference}`;
  }
  if (typeof record.bookingId === 'string' && record.bookingId) {
    return `/booking/${record.bookingId}`;
  }
  return '/notifications';
}

export function kindForPushData(data: Record<string, unknown>, category?: string | null): NotificationKind {
  const type = typeof data.type === 'string' ? data.type : '';
  const resolvedCategory = category ?? (typeof data.category === 'string' ? data.category : '');
  if (type.startsWith('payment') || resolvedCategory === 'payment') return 'payment';
  if (type === 'promo' || resolvedCategory === 'promo') return 'promo';
  if (type === 'system' || resolvedCategory === 'system') return 'system';
  if (type.startsWith('support') || resolvedCategory === 'support') return 'system';
  if (type === 'security') return 'security';
  return 'booking';
}

/** A row from `GET /notifications`, as the customer app needs it. */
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

/** Maps a durable `notifications` row to the customer app's drawer item. */
export function notificationFromServerRow(row: ServerNotificationRow): AppNotification {
  const payload: Record<string, unknown> = {
    type: row.type,
    ...(row.category ? { category: row.category } : {}),
    ...(row.data ?? {}),
  };
  return {
    id: row.id,
    kind: kindForPushData(payload, row.category),
    title: row.title,
    body: row.body,
    createdAtISO: row.created_at,
    read: Boolean(row.read_at),
    href: routeForPushData(payload),
    section: typeof payload.section === 'string' ? payload.section : undefined,
  };
}
