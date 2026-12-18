/** Bookings created this recently get a "New" beacon. */
export const NEW_BOOKING_WINDOW_MS = 30 * 60 * 1000;

export const isNewBooking = (booking: { createdAt?: string | null }, now: number): boolean => {
  if (!booking.createdAt) return false;
  const created = Date.parse(booking.createdAt);
  return Number.isFinite(created) && now - created < NEW_BOOKING_WINDOW_MS;
};
