/** Same rules as the desktop console: new for 30 minutes, overdue after 2 hours unassigned. */
export const NEW_BOOKING_WINDOW_MS = 30 * 60 * 1000;
export const OVERDUE_ASSIGNMENT_MS = 2 * 60 * 60 * 1000;

export function isNewBooking(createdAt: string | null | undefined, now: number): boolean {
  if (!createdAt) return false;
  const created = Date.parse(createdAt);
  return Number.isFinite(created) && now - created < NEW_BOOKING_WINDOW_MS;
}

export function isOverdueUnassigned(
  booking: {
    created_at?: string | null;
    status: string;
    job_assignments?: { status: string }[];
  },
  now: number,
): boolean {
  if (!booking.created_at) return false;
  if (booking.status === 'completed' || booking.status === 'cancelled') return false;
  const hasCrew = (booking.job_assignments ?? []).some(
    (row) => row.status !== 'removed' && row.status !== 'declined',
  );
  if (hasCrew) return false;
  const created = Date.parse(booking.created_at);
  return Number.isFinite(created) && now - created > OVERDUE_ASSIGNMENT_MS;
}
