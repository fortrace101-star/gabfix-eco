import type { PageId } from '../types';

export type SupportFocus = { kind: 'ticket' | 'chat'; id: string };

/**
 * Maps an alert payload (`data.route`, `data.type`, ids) to the console page
 * that answers it. The mobile apps use the route directly; the console is
 * hash/page based, so it opens the closest page instead.
 */
export function pageForNotification(
  data: Record<string, unknown> | null | undefined,
): PageId | null {
  if (!data) return null;
  const route = typeof data.route === 'string' ? data.route : '';
  const type = typeof data.type === 'string' ? data.type : '';

  if (data.costId || type === 'job_cost') return 'costs';
  if (route.startsWith('/cash') || type.startsWith('cash_') || data.disputeId) return 'cash';
  if (route.startsWith('/inspections') || type.startsWith('inspection') || data.inspectionId) {
    return 'quotes';
  }
  if (route.startsWith('/payments') || type.startsWith('payment_')) return 'payments';
  if (type.startsWith('support') || route.startsWith('/support')) return 'support';
  if (type === 'assignment' || type === 'quote' || type === 'booking' || route.startsWith('/jobs')) {
    return 'bookings';
  }
  if (route === '/' || route === '') return 'overview';
  return null;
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
