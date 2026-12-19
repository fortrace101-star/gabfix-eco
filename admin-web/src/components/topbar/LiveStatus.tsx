import { cx } from '../../lib/format';
import type { LiveStatus } from '../../lib/live';

export function LiveStatus({ live, onRefresh }: { live: LiveStatus; onRefresh?: () => void }) {
  if (live === 'offline') {
    return (
      <button
        type="button"
        className={cx('live-pill', `live-${live}`)}
        onClick={() => onRefresh?.()}
        title="Realtime is unavailable; click to refresh"
        aria-label="Offline. Refresh."
      >
        <span className="live-dot" />
        Offline · Refresh
      </button>
    );
  }
  if (live === 'connecting') {
    return (
      <span className={cx('live-pill', `live-${live}`)} role="status" aria-live="polite">
        <span className="live-dot" />
        Connecting…
      </span>
    );
  }
  return (
    <span className={cx('live-pill', `live-${live}`)} role="status" aria-live="polite">
      <span className="live-dot" />
      <span className="sr-only">Realtime connected</span>
    </span>
  );
}