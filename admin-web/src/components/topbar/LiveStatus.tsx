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
      >
        <span className="live-dot" />
        Manual refresh
      </button>
    );
  }
  return (
    <span
      className={cx('live-pill', `live-${live}`)}
      title={
        live === 'live'
          ? 'Realtime is on: new bookings, payments and messages appear without refreshing'
          : 'Connecting to live updates…'
      }
    >
      <span className="live-dot" />
      {live === 'live' ? 'Live' : 'Connecting'}
    </span>
  );
}