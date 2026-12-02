import { useCallback, useEffect, useState } from 'react';

import {
  breakdownForService,
  reviewsForService,
  type RatingBreakdown,
  type ServiceReview,
} from '@/config/reviews';
import { fetchServiceReviews } from '@/lib/api/reviews';
import { hasApiBaseUrl } from '@/lib/config';

type Result = {
  reviews: readonly ServiceReview[];
  breakdown: readonly RatingBreakdown[];
  /** Server average when it has reviews, so the number matches the list. */
  average: number | null;
  total: number;
  source: 'server' | 'local';
  /** Another page is available (server only). */
  hasMore: boolean;
  loadingMore: boolean;
  loadMore: () => void;
};

const PAGE_SIZE = 20;

const dateLabel = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};

const toReview = (slug: string, entry: {
  rating: number;
  comment: string;
  createdAt: string;
  author: string;
  photos: string[];
}, index: number): ServiceReview => ({
  id: `api-${slug}-${index}-${entry.createdAt}`,
  serviceSlugs: [slug],
  name: entry.author,
  initials: entry.author,
  date: dateLabel(entry.createdAt),
  dateISO: entry.createdAt.slice(0, 10),
  stars: entry.rating,
  comment: entry.comment,
  photos: entry.photos,
});

const toBreakdown = (distribution: number[]): RatingBreakdown[] =>
  [5, 4, 3, 2, 1].map((stars) => ({
    stars: stars as RatingBreakdown['stars'],
    count: distribution[stars - 1] ?? 0,
  }));

type ServerState = {
  key: string;
  slug: string;
  reviews: ServiceReview[];
  distribution: number[];
  count: number;
  average: number;
  nextCursor: string | null;
};

/**
 * P21 reviews. Reads the published feed from `GET /services/{slug}/reviews` when the
 * API is configured; otherwise the bundled sample in `src/config/reviews.ts` stands in.
 * Pages are keyset-cursored, so a new review arriving mid-scroll cannot duplicate a row.
 */
export function useServiceReviews(slug: string): Result {
  const [server, setServer] = useState<ServerState | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const key = `reviews:${slug}:${hasApiBaseUrl ? 'api' : 'local'}`;

  useEffect(() => {
    if (!hasApiBaseUrl || !slug) return undefined;

    let cancelled = false;
    fetchServiceReviews(slug, PAGE_SIZE)
      .then((feed) => {
        if (cancelled || !feed) return;
        // An empty feed is a real answer: nothing has been published for this service yet.
        setServer({
          key,
          slug,
          reviews: feed.reviews.map((entry, index) => toReview(slug, entry, index)),
          distribution: feed.summary.distribution,
          count: feed.summary.count,
          average: feed.summary.average,
          nextCursor: feed.nextCursor,
        });
      })
      .catch(() => {
        // Keep the bundled sample rather than showing an error for a public list.
      });

    return () => {
      cancelled = true;
    };
  }, [key, slug]);

  const loadMore = useCallback(() => {
    if (!server || !server.nextCursor || loadingMore) return;
    const cursor = server.nextCursor;
    setLoadingMore(true);
    fetchServiceReviews(slug, PAGE_SIZE, cursor)
      .then((feed) => {
        if (!feed) return;
        setServer((current) => {
          if (!current || current.slug !== slug || current.nextCursor !== cursor) return current;
          const offset = current.reviews.length;
          return {
            ...current,
            reviews: [
              ...current.reviews,
              ...feed.reviews.map((entry, index) => toReview(slug, entry, offset + index)),
            ],
            nextCursor: feed.nextCursor,
          };
        });
      })
      .catch(() => {
        // Leave the cursor alone: the customer can tap Load more again.
      })
      .finally(() => setLoadingMore(false));
  }, [loadingMore, server, slug]);

  if (server && server.key === key) {
    return {
      reviews: server.reviews,
      breakdown: toBreakdown(server.distribution),
      average: server.count > 0 ? server.average : null,
      total: server.count,
      source: 'server',
      hasMore: Boolean(server.nextCursor),
      loadingMore,
      loadMore,
    };
  }

  return {
    reviews: reviewsForService(slug),
    breakdown: breakdownForService(slug),
    average: null,
    total: reviewsForService(slug).length,
    source: 'local',
    hasMore: false,
    loadingMore: false,
    loadMore: () => undefined,
  };
}
