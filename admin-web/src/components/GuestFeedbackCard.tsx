import { useEffect, useState } from 'react';
import { SectionCard, StatusChip } from './ui';
import { formatDateTime } from '../lib/format';
import { supabase } from '../lib/supabase';

type FeedbackRow = {
  id: string;
  rating: number;
  comment: string | null;
  created_at: string;
  bookings: { reference: string; customer_name: string | null } | null;
};

/**
 * Customer feedback sent from a guest link after a visit. The desk can read the
 * table under RLS (`is_desk()`), so this loads on its own and needs no console data.
 */
export function GuestFeedbackCard() {
  const [rows, setRows] = useState<FeedbackRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    setError(null);
    void supabase
      .from('booking_feedback')
      .select('id, rating, comment, created_at, bookings(reference, customer_name)')
      .order('created_at', { ascending: false })
      .limit(5)
      .then(({ data, error: loadError }) => {
        if (loadError) setError(loadError.message);
        else setRows((data ?? []) as unknown as FeedbackRow[]);
        setLoading(false);
      });
  };
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const average = rows.length
    ? (rows.reduce((sum, row) => sum + row.rating, 0) / rows.length).toFixed(1)
    : null;

  return (
    <SectionCard
      title="Customer feedback"
      meta={average ? `${average} / 5 from the last ${rows.length}` : 'From guest links'}
      action={<StatusChip label={`${rows.length} new`} tone={rows.length ? 'success' : 'neutral'} />}
    >
      {loading ? <p className="muted-small">Loading feedback…</p> : null}
      {error ? (
        <p className="muted-small">
          Could not load feedback. <button type="button" className="text-btn" onClick={load}>Retry</button>
        </p>
      ) : null}
      {!loading && !error && rows.length === 0 ? (
        <p className="muted-small">No customer feedback yet. Feedback arrives after a visit through the guest link.</p>
      ) : null}
      {rows.map((row) => (
        <div className="rail-item compact" key={row.id}>
          <div className="rail-item-top">
            <span>
              <strong>{row.bookings?.reference ?? 'Booking'}</strong>
              <small>
                {row.bookings?.customer_name ?? 'Customer'} · {formatDateTime(row.created_at)}
              </small>
            </span>
            <strong>{'★'.repeat(row.rating)}</strong>
          </div>
          {row.comment ? <p className="muted-small">{row.comment}</p> : null}
        </div>
      ))}
    </SectionCard>
  );
}
