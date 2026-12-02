import { apiRequest } from '@/lib/api/client';
import { hasApiBaseUrl } from '@/lib/config';

/** One published rating on a service page (P21). */
export type ServiceReviewEntry = {
  rating: number;
  comment: string;
  createdAt: string;
  /** Initials only; the API never sends the reviewer's name. */
  author: string;
  /** Short-lived signed URLs for the photos attached to the rating. */
  photos: string[];
};

export type ServiceReviewSummary = {
  count: number;
  average: number;
  /** Five buckets, 1 star first. */
  distribution: number[];
};

export type ServiceReviewsFeed = {
  service?: { id: string; slug: string; name: string };
  summary: ServiceReviewSummary;
  reviews: ServiceReviewEntry[];
  hasMore: boolean;
  /** `created_at|id` keyset cursor for the next page. */
  nextCursor: string | null;
};

/** `GET /services/{slug}/reviews`; null when no API is configured. */
export async function fetchServiceReviews(
  slug: string,
  limit = 20,
  cursor?: string,
): Promise<ServiceReviewsFeed | null> {
  if (!hasApiBaseUrl || !slug) return null;
  const query = `limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
  return apiRequest<ServiceReviewsFeed>(
    `/services/${encodeURIComponent(slug)}/reviews?${query}`,
  );
}

export type ReviewPhotoTarget = { path: string; uploadUrl: string };

/**
 * `POST /bookings/{id}/reviews/photos` — signed upload links for up to three photos
 * on a completed booking's review; null when no API is configured.
 */
export async function requestReviewPhotoTargets(
  bookingId: string,
  photos: { contentType: string; bytes: number }[],
): Promise<ReviewPhotoTarget[] | null> {
  if (!hasApiBaseUrl || photos.length === 0) return null;
  const { uploads } = await apiRequest<{ uploads: ReviewPhotoTarget[] }>(
    `/bookings/${encodeURIComponent(bookingId)}/reviews/photos`,
    { method: 'POST', body: { photos } },
  );
  return uploads;
}

export type ReviewSubmission = {
  jobStars?: number;
  cleanerStars?: number;
  comment?: string;
  /** Paths returned by `requestReviewPhotoTargets` after the files land. */
  photoPaths?: string[];
};

/**
 * P27f: `POST /bookings/{id}/reviews`. The server keeps one service rating and one
 * technician rating per booking, and only accepts a completed job. Returns false
 * when no API is configured so the screen keeps its local record.
 */
export async function submitBookingReview(
  bookingId: string,
  review: ReviewSubmission,
): Promise<boolean> {
  if (!hasApiBaseUrl) return false;
  await apiRequest<{ review: unknown }>(
    `/bookings/${encodeURIComponent(bookingId)}/reviews`,
    { method: 'POST', body: review },
  );
  return true;
}
