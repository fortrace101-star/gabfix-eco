/**
 * Rating maths shared by the console (S-3): job satisfaction from guest links
 * and app reviews, and cleaner scores from real technician reviews.
 */

export type JobRatingRow = {
  bookingId?: string | null;
  rating: number;
};

export type SatisfactionSummary = {
  average: string;
  count: number;
};

export type TechnicianRatingRow = {
  technician_id?: string | null;
  rating: number;
};

const round1 = (value: number): number => Math.round(value * 10) / 10;

/**
 * Merge job-level ratings from guest links (`booking_feedback`) and app service
 * reviews (`reviews`, target `service`). A booking rated in both places counts
 * once, because both are the customer's score for the same job. Ratings outside
 * 1 to 5 are ignored.
 */
export function summarizeSatisfaction(
  guestFeedback: readonly JobRatingRow[],
  serviceReviews: readonly JobRatingRow[],
): SatisfactionSummary | null {
  const byBooking = new Map<string, number>();
  const loose: number[] = [];
  for (const row of [...guestFeedback, ...serviceReviews]) {
    const rating = Number(row.rating);
    if (!Number.isFinite(rating) || rating < 1 || rating > 5) continue;
    const key = (row.bookingId ?? '').trim();
    if (key) {
      if (!byBooking.has(key)) byBooking.set(key, rating);
      continue;
    }
    loose.push(rating);
  }
  const ratings = [...byBooking.values(), ...loose];
  if (ratings.length === 0) return null;
  const total = ratings.reduce((sum, value) => sum + value, 0);
  return { average: round1(total / ratings.length).toFixed(1), count: ratings.length };
}

/** Average of one technician's real reviews, or null when none exist. */
export function technicianAverage(
  rows: readonly TechnicianRatingRow[],
  technicianId: string,
): number | null {
  let sum = 0;
  let count = 0;
  for (const row of rows) {
    if (row.technician_id !== technicianId) continue;
    const raw = row.rating as number | null | undefined;
    if (typeof raw !== 'number' || !Number.isFinite(raw)) continue;
    sum += raw;
    count += 1;
  }
  return count > 0 ? sum / count : null;
}

/**
 * Cleaner score shown in the console: the real review average when reviews
 * exist, else the legacy `priority_rating` formula.
 */
export function cleanerRating(
  averageFromReviews: number | null,
  priorityRating: number,
): number {
  return averageFromReviews !== null
    ? round1(averageFromReviews)
    : round1(3.8 + (Number(priorityRating) || 0) * 0.2);
}
