import type { PageId } from '../types';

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
