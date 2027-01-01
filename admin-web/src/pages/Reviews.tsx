import { useEffect, useMemo, useState } from 'react';
import { Icon } from '../components/Icon';
import {
  Button,
  EmptyState,
  KpiCard,
  PageHeader,
  SectionCard,
  StatusChip,
} from '../components/ui';
import { formatDateTime, formatShortDate, downloadCsv } from '../lib/format';
import { supabase } from '../lib/supabase';

type AppReview = {
  id: string;
  target_type: 'service' | 'technician';
  rating: number;
  comment: string | null;
  photo_paths: string[] | null;
  created_at: string;
  booking_id: string;
  customer_id: string | null;
  bookings: { reference: string; customer_name: string | null } | null;
  services: { name: string } | null;
  technician_profiles: { display_name: string } | null;
};

type GuestFeedback = {
  id: string;
  rating: number;
  comment: string | null;
  created_at: string;
  followed_up_at: string | null;
  booking_id: string | null;
  customer_id: string | null;
  bookings: { reference: string; customer_name: string | null } | null;
};

export function ReviewsPage({
  notify,
}: {
  notify: (message: string) => void;
}) {
  const [tab, setTab] = useState<'app' | 'guest'>('app');
  const [appReviews, setAppReviews] = useState<AppReview[]>([]);
  const [guestFeedback, setGuestFeedback] = useState<GuestFeedback[]>([]);
  const [photoUrls, setPhotoUrls] = useState<Map<string, string>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [ratingFilter, setRatingFilter] = useState('All ratings');
  const [targetFilter, setTargetFilter] = useState('All targets');

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [reviewsRes, feedbackRes] = await Promise.all([
        supabase
          .from('reviews')
          .select(
            'id, target_type, rating, comment, photo_paths, created_at, booking_id, customer_id, bookings(reference, customer_name), services(name), technician_profiles(display_name)',
          )
          .order('created_at', { ascending: false }),
        supabase
          .from('booking_feedback')
          .select('id, rating, comment, created_at, followed_up_at, booking_id, customer_id, bookings(reference, customer_name)')
          .order('created_at', { ascending: false }),
      ]);
      if (reviewsRes.error) throw reviewsRes.error;
      if (feedbackRes.error) throw feedbackRes.error;
      const reviews = (reviewsRes.data ?? []) as unknown as AppReview[];
      const feedback = (feedbackRes.data ?? []) as unknown as GuestFeedback[];
      setAppReviews(reviews);
      setGuestFeedback(feedback);
      // Signed links for review photos.
      const paths = reviews.flatMap((row) =>
        Array.isArray(row.photo_paths) ? row.photo_paths : [],
      );
      const signed = new Map<string, string>();
      if (paths.length) {
        const { data: links } = await supabase.storage
          .from('review-media')
          .createSignedUrls(paths, 60 * 60);
        for (const link of links ?? []) {
          if (link.path && link.signedUrl) signed.set(link.path, link.signedUrl);
        }
      }
      setPhotoUrls(signed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load reviews.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const followUp = async (id: string) => {
    const { error: updateError } = await supabase
      .from('booking_feedback')
      .update({ followed_up_at: new Date().toISOString() })
      .eq('id', id);
    if (updateError) {
      notify('Could not mark as followed up.');
      return;
    }
    setGuestFeedback((current) =>
      current.map((row) =>
        row.id === id ? { ...row, followed_up_at: new Date().toISOString() } : row,
      ),
    );
    notify('Marked as followed up.');
  };

  const filteredApp = useMemo(() => {
    const term = query.trim().toLowerCase();
    return appReviews.filter((row) => {
      const matchesQuery =
        !term ||
        [
          row.bookings?.reference,
          row.bookings?.customer_name,
          row.services?.name,
          row.technician_profiles?.display_name,
          row.comment,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(term);
      const matchesRating =
        ratingFilter === 'All ratings' || String(row.rating) === ratingFilter;
      const matchesTarget =
        targetFilter === 'All targets' ||
        (targetFilter === 'Service' && row.target_type === 'service') ||
        (targetFilter === 'Cleaner' && row.target_type === 'technician');
      return matchesQuery && matchesRating && matchesTarget;
    });
  }, [appReviews, query, ratingFilter, targetFilter]);

  const filteredGuest = useMemo(() => {
    const term = query.trim().toLowerCase();
    return guestFeedback.filter((row) => {
      const matchesQuery =
        !term ||
        [row.bookings?.reference, row.bookings?.customer_name, row.comment]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(term);
      const matchesRating =
        ratingFilter === 'All ratings' || String(row.rating) === ratingFilter;
      return matchesQuery && matchesRating;
    });
  }, [guestFeedback, query, ratingFilter]);

  const appAverage = useMemo(() => {
    if (appReviews.length === 0) return null;
    const total = appReviews.reduce((sum, row) => sum + Number(row.rating), 0);
    return (total / appReviews.length).toFixed(1);
  }, [appReviews]);

  const guestAverage = useMemo(() => {
    if (guestFeedback.length === 0) return null;
    const total = guestFeedback.reduce((sum, row) => sum + row.rating, 0);
    return (total / guestFeedback.length).toFixed(1);
  }, [guestFeedback]);

  const lowCount = useMemo(
    () =>
      [...appReviews, ...guestFeedback].filter((row) => Number(row.rating) <= 2).length,
    [appReviews, guestFeedback],
  );

  const exportRows = () => {
    const rows =
      tab === 'app'
        ? filteredApp.map((row) => [
            row.bookings?.reference ?? '',
            row.bookings?.customer_name ?? '',
            row.target_type === 'service' ? 'Service' : 'Cleaner',
            row.target_type === 'service'
              ? (row.services?.name ?? '')
              : (row.technician_profiles?.display_name ?? ''),
            row.rating,
            row.comment ?? '',
            formatShortDate(row.created_at),
          ])
        : filteredGuest.map((row) => [
            row.bookings?.reference ?? '',
            row.bookings?.customer_name ?? '',
            row.rating,
            row.comment ?? '',
            row.followed_up_at ? 'Followed up' : 'Pending',
            formatShortDate(row.created_at),
          ]);
    const header =
      tab === 'app'
        ? ['Booking', 'Customer', 'Target', 'Subject', 'Rating', 'Comment', 'Date']
        : ['Booking', 'Customer', 'Rating', 'Comment', 'Follow-up', 'Date'];
    downloadCsv(`gabfix-reviews-${tab}.csv`, [header, ...rows]);
  };

  return (
    <div className="page">
      <PageHeader
        eyebrow="Quality"
        title="Customer reviews"
        subtitle="App ratings and guest-link feedback, in one place."
        actions={
          <Button icon="download" onClick={exportRows}>
            Export CSV
          </Button>
        }
      />

      <div className="kpis">
        <KpiCard
          label="App reviews"
          value={String(appReviews.length)}
          detail={appAverage ? `${appAverage} / 5 average` : 'No reviews yet'}
          icon="spark"
        />
        <KpiCard
          label="Guest feedback"
          value={String(guestFeedback.length)}
          detail={guestAverage ? `${guestAverage} / 5 average` : 'From guest links'}
          icon="messages"
          tone="blue"
        />
        <KpiCard
          label="Low ratings"
          value={String(lowCount)}
          detail="2 stars or below"
          icon="alert"
          tone="rose"
        />
        <KpiCard
          label="Photos"
          value={String(appReviews.reduce((sum, row) => sum + (row.photo_paths?.length ?? 0), 0))}
          detail="Attached to app reviews"
          icon="image"
          tone="yellow"
        />
      </div>

      <SectionCard>
        <div className="filter-bar">
          <div className="tab-row" role="tablist" aria-label="Review source">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'app'}
              className={tab === 'app' ? 'tab active' : 'tab'}
              onClick={() => setTab('app')}
            >
              App reviews ({appReviews.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'guest'}
              className={tab === 'guest' ? 'tab active' : 'tab'}
              onClick={() => setTab('guest')}
            >
              Guest feedback ({guestFeedback.length})
            </button>
          </div>
          <label className="search-field">
            <Icon name="search" size={16} />
            <span className="sr-only">Search reviews</span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search booking, customer, comment"
            />
          </label>
          <label className="select-field">
            <span className="sr-only">Rating</span>
            <select value={ratingFilter} onChange={(event) => setRatingFilter(event.target.value)}>
              <option>All ratings</option>
              <option>5</option>
              <option>4</option>
              <option>3</option>
              <option>2</option>
              <option>1</option>
            </select>
          </label>
          {tab === 'app' ? (
            <label className="select-field">
              <span className="sr-only">Target</span>
              <select value={targetFilter} onChange={(event) => setTargetFilter(event.target.value)}>
                <option>All targets</option>
                <option>Service</option>
                <option>Cleaner</option>
              </select>
            </label>
          ) : null}
        </div>

        {loading ? <p className="page-loading" role="status">Loading reviews…</p> : null}
        {error ? (
          <p className="muted-small">
            Could not load reviews.{' '}
            <button type="button" className="text-btn" onClick={() => void load()}>
              Retry
            </button>
          </p>
        ) : null}

        {!loading && !error && tab === 'app' && filteredApp.length === 0 ? (
          <EmptyState
            icon="spark"
            title="No app reviews found"
            detail="Customers rate a job in the app after it is completed."
          />
        ) : null}

        {!loading && !error && tab === 'app' && filteredApp.length > 0 ? (
          <div className="table-scroll" role="region" aria-label="App reviews" tabIndex={0}>
            <table className="table">
              <thead>
                <tr>
                  <th>Booking</th>
                  <th>Customer</th>
                  <th>Target</th>
                  <th>Rating</th>
                  <th>Comment</th>
                  <th>Photos</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                {filteredApp.map((row) => {
                  const target =
                    row.target_type === 'service'
                      ? (row.services?.name ?? 'Service')
                      : (row.technician_profiles?.display_name ?? 'Cleaner');
                  const photos = (Array.isArray(row.photo_paths) ? row.photo_paths : [])
                    .map((path) => ({ path, url: photoUrls.get(path) }))
                    .filter((photo): photo is { path: string; url: string } => Boolean(photo.url));
                  return (
                    <tr key={row.id}>
                      <td>
                        <strong>{row.bookings?.reference ?? 'Booking'}</strong>
                      </td>
                      <td>{row.bookings?.customer_name ?? 'Customer'}</td>
                      <td>
                        <StatusChip
                          label={row.target_type === 'service' ? 'Service' : 'Cleaner'}
                          tone={row.target_type === 'service' ? 'info' : 'neutral'}
                        />
                        <div className="cell-sub">{target}</div>
                      </td>
                      <td>
                        <strong className={row.rating <= 2 ? 'text-danger' : ''}>
                          {'★'.repeat(row.rating)}
                        </strong>
                      </td>
                      <td className="cell-sub">{row.comment || '—'}</td>
                      <td>
                        {photos.length ? (
                          photos.map((photo, index) => (
                            <a
                              key={photo.path}
                              href={photo.url}
                              target="_blank"
                              rel="noreferrer"
                              className="text-btn"
                            >
                              Photo {index + 1}
                            </a>
                          ))
                        ) : (
                          <span className="cell-sub">—</span>
                        )}
                      </td>
                      <td className="nowrap">{formatDateTime(row.created_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}

        {!loading && !error && tab === 'guest' && filteredGuest.length === 0 ? (
          <EmptyState
            icon="messages"
            title="No guest feedback found"
            detail="Feedback arrives after a visit through the guest link."
          />
        ) : null}

        {!loading && !error && tab === 'guest' && filteredGuest.length > 0 ? (
          <div className="table-scroll" role="region" aria-label="Guest feedback" tabIndex={0}>
            <table className="table">
              <thead>
                <tr>
                  <th>Booking</th>
                  <th>Customer</th>
                  <th>Rating</th>
                  <th>Comment</th>
                  <th>Follow-up</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                {filteredGuest.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <strong>{row.bookings?.reference ?? 'Booking'}</strong>
                    </td>
                    <td>{row.bookings?.customer_name ?? 'Customer'}</td>
                    <td>
                      <strong className={row.rating <= 2 ? 'text-danger' : ''}>
                        {'★'.repeat(row.rating)}
                      </strong>
                    </td>
                    <td className="cell-sub">{row.comment || '—'}</td>
                    <td>
                      {row.rating <= 2 && !row.followed_up_at ? (
                        <Button variant="secondary" onClick={() => void followUp(row.id)}>
                          Follow up
                        </Button>
                      ) : row.followed_up_at ? (
                        <span className="cell-sub">
                          Followed up {formatDateTime(row.followed_up_at)}
                        </span>
                      ) : (
                        <span className="cell-sub">—</span>
                      )}
                    </td>
                    <td className="nowrap">{formatDateTime(row.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </SectionCard>
    </div>
  );
}
