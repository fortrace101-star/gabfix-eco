import type { PageId } from '../types';

export type SupportFocus = { kind: 'ticket' | 'chat'; id: string };

/**
 * What a notification should open: the page, plus the record to focus when the
 * page can open one (bookings today; more pages can opt in later).
 */
export type NotificationTarget = {
  page: PageId;
  focus?: { page: PageId; id: string };
};

/**
 * Maps an alert payload (`data.route`, `data.type`, ids) to the console page
 * that answers it. The mobile apps use the route directly; the console is
 * hash/page based, so it opens the closest page instead.
 *
 * Returns the target page plus, when the payload carries an id for a page that
 * can open a record (bookings), the record to focus. Ticket and chat ids are
 * handled separately by `supportFocusForNotification`.
 */
export function pageForNotification(
  data: Record<string, unknown> | null | undefined,
): NotificationTarget | null {
  if (!data) return null;
  const route = typeof data.route === 'string' ? data.route : '';
  const type = typeof data.type === 'string' ? data.type : '';

  let page: PageId | null = null;
  if (data.costId || type === 'job_cost') page = 'costs';
  else if (route.startsWith('/cash') || type.startsWith('cash_') || data.disputeId) page = 'cash';
  else if (route.startsWith('/inspections') || type.startsWith('inspection') || data.inspectionId) page = 'quotes';
  else if (route.startsWith('/payments') || type.startsWith('payment_')) page = 'payments';
  else if (type.startsWith('support') || route.startsWith('/support')) page = 'support';
  else if (type === 'assignment' || type === 'quote' || type === 'booking' || route.startsWith('/jobs')) page = 'bookings';
  else if (route === '/' || route === '') page = 'overview';

  if (!page) return null;

  // Only pages that actually consume the generic focus hand-off get a focus id,
  // so we never leave a stale record id in state for a page that ignores it.
  let focus: { page: PageId; id: string } | undefined;
  if (page === 'bookings' && typeof data.bookingId === 'string' && data.bookingId) {
    focus = { page: 'bookings', id: data.bookingId };
  }

  return { page, focus };
}

/** The Support thread a notification or push points at, when it carries an id. */
export function supportFocusForNotification(
  data: Record<string, unknown> | null | undefined,
): SupportFocus | null {
  if (!data) return null;
  if (typeof data.ticketId === 'string' && data.ticketId) {
    return { kind: 'ticket', id: data.ticketId };
  }
  if (typeof data.conversationId === 'string' && data.conversationId) {
    return { kind: 'chat', id: data.conversationId };
  }
  return null;
}
