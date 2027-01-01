import { useEffect, useState } from 'react';
import { Icon } from './Icon';
import { SectionCard, StatusChip } from './ui';
import { formatDateTime } from '../lib/format';
import { supabase } from '../lib/supabase';

type ReviewRow = {
  id: string;
  target_type: 'service' | 'technician';
  rating: number;
  comment: string | null;
  photo_paths: string[] | null;
  created_at: string;
  bookings: { reference: string } | null;
  services: { name: string } | null;
  technician_profiles: { display_name: string } | null;
};

/**
 * Latest app reviews (S-3): service ratings with comments and photos, plus
 * technician ratings. The desk can read `reviews` under RLS (`is_desk()`), and
 * the review photos live in the private `review-media` bucket, so they need a
 * signed read link.
 */
export function ReviewsCard({
  refreshKey = 0,
  onOpen,
}: {
  refreshKey?: number;
  onOpen?: () => void;
}) {
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const [photoUrls, setPhotoUrls] = useState<Map<string, string>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    setError(null);
    void supabase
      .from('reviews')
      .select(
        'id, target_type, rating, comment, photo_paths, created_at, bookings(reference), services(name), technician_profiles(display_name)',
      )
      .order('created_at', { ascending: false })
      .limit(5)
      .then(async ({ data, error: loadError }) => {
        if (loadError) {
          setError(loadError.message);
          setLoading(false);
          return;
        }
        const loaded = (data ?? []) as unknown as ReviewRow[];
        const paths = loaded.flatMap((row) =>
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
        setRows(loaded);
        setLoading(false);
      });
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  const serviceRows = rows.filter((row) => row.target_type === 'service');
  const average = serviceRows.length
    ? (
        serviceRows.reduce((sum, row) => sum + Number(row.rating), 0) / serviceRows.length
      ).toFixed(1)
    : null;

  return (
    <SectionCard
      title="Customer reviews"
      meta={
        average
          ? `${average} / 5 from the last ${serviceRows.length} service rating${serviceRows.length === 1 ? '' : 's'}`
          : 'From the app'
      }
      action={
        <StatusChip
          label={rows.length ? `${rows.length} shown` : 'None yet'}
          tone={rows.length ? 'success' : 'neutral'}
        />
      }
    >
      {loading ? <p className="muted-small">Loading reviews…</p> : null}
      {error ? (
        <p className="muted-small">
          Could not load reviews.{' '}
          <button type="button" className="text-btn" onClick={load}>
            Retry
          </button>
        </p>
      ) : null}
      {!loading && !error && rows.length === 0 ? (
        <p className="muted-small">
          No app reviews yet. Customers rate a job in the app after it is completed.
        </p>
      ) : null}
      {!loading && !error
        ? rows.map((row) => {
            const target =
              row.target_type === 'service'
                ? (row.services?.name ?? 'Service')
                : (row.technician_profiles?.display_name ?? 'Cleaner');
            const photos = (Array.isArray(row.photo_paths) ? row.photo_paths : [])
              .map((path) => ({ path, url: photoUrls.get(path) }))
              .filter((photo): photo is { path: string; url: string } => Boolean(photo.url));
            return (
              <div className="rail-item compact" key={row.id}>
                <div className="rail-item-top">
                  <span>
                    <strong>{row.bookings?.reference ?? 'Booking'}</strong>
                    <small>
                      {row.target_type === 'service' ? 'Service' : 'Cleaner'}: {target} ·{' '}
                      {formatDateTime(row.created_at)}
                    </small>
                  </span>
                  <strong className={row.rating <= 2 ? 'text-danger' : ''}>
                    {'★'.repeat(row.rating)}
                  </strong>
                </div>
                {row.comment ? <p className="muted-small">{row.comment}</p> : null}
                {photos.length ? (
                  <p className="muted-small">
                    Photos:{' '}
                    {photos.map((photo, index) => (
                      <span key={photo.path}>
                        {index > 0 ? ' · ' : null}
                        <a href={photo.url} target="_blank" rel="noreferrer">
                          Photo {index + 1}
                        </a>
                      </span>
                    ))}
                  </p>
                ) : null}
              </div>
            );
          })
        : null}
      {onOpen ? (
        <button type="button" className="card-link" onClick={onOpen}>
          Open customer reviews <Icon name="chevronRight" size={14} />
        </button>
      ) : null}
    </SectionCard>
  );
}
