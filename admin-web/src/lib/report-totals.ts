/**
 * Report totals for the console (M1): per-day revenue/booking counts and the
 * completion rate. Kept free of React so the maths can be unit tested.
 */

export type RevenueDayTotal = {
  dateISO: string;
  value: number;
  count: number;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Paid total and booking count for each of the last `days` days, ending at the
 * latest booking date (or today when there are no bookings). The day count is
 * the real number of bookings on that day, and the paid total sums `paid`.
 */
export function revenueByDay(
  bookings: readonly { dateISO: string; paid: number }[],
  days: number,
  todayISO = new Date().toISOString().slice(0, 10),
): RevenueDayTotal[] {
  const dates = bookings
    .map((booking) => booking.dateISO)
    .filter((date) => ISO_DATE.test(date))
    .sort();
  const latest = dates.at(-1) ?? todayISO;
  const latestDate = new Date(`${latest}T00:00:00Z`);
  const totals: RevenueDayTotal[] = [];
  for (let index = 0; index < days; index += 1) {
    const day = new Date(latestDate);
    day.setUTCDate(latestDate.getUTCDate() - (days - 1 - index));
    const dateISO = day.toISOString().slice(0, 10);
    const rows = bookings.filter((booking) => booking.dateISO === dateISO);
    totals.push({
      dateISO,
      value: rows.reduce((sum, booking) => sum + booking.paid, 0),
      count: rows.length,
    });
  }
  return totals;
}

/** Share of bookings that are completed, rounded to a whole percent. Zero when empty. */
export function completionRate(bookings: readonly { status: string }[]): number {
  if (bookings.length === 0) return 0;
  const completed = bookings.filter((booking) => booking.status === 'Completed').length;
  return Math.round((completed / bookings.length) * 100);
}
