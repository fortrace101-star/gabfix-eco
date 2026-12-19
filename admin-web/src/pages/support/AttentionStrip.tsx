import { waitingAge } from '../../lib/support-queue';
import type { AttentionTile, QueueFilter, SupportCounts } from './useSupportData';

function Tile({
  label,
  tile,
  accent,
  onClick,
}: {
  label: string;
  tile: AttentionTile;
  accent: boolean;
  onClick?: () => void;
}) {
  const age = tile.count > 0 ? waitingAge(tile.oldest) : null;
  const detail =
    tile.count === 0
      ? 'All caught up'
      : age
        ? age.text.replace(/^waiting /, 'oldest ')
        : 'Needs a reply';
  const body = (
    <>
      <span className="support-tile-label">{label}</span>
      <strong className="support-tile-count">
        {tile.count}
        {tile.count > 0 ? <span className="support-dot" aria-hidden="true" /> : null}
      </strong>
      <span className="support-tile-sub">{detail}</span>
    </>
  );
  return onClick ? (
    <button
      type="button"
      className={`support-tile${accent ? ' support-tile-accent' : ''}`}
      onClick={onClick}
      aria-label={`${label}: ${tile.count}, ${detail}`}
    >
      {body}
    </button>
  ) : (
    <div className={`support-tile${accent ? ' support-tile-accent' : ''}`}>{body}</div>
  );
}

export function AttentionStrip({
  counts,
  onOpen,
}: {
  counts: SupportCounts;
  onOpen: (kind: 'ticket' | 'chat', filter: QueueFilter) => void;
}) {
  return (
    <div className="support-strip" role="region" aria-label="Support attention summary">
      <Tile
        label="New tickets"
        tile={counts.newTickets}
        accent={counts.newTickets.count > 0}
        onClick={() => onOpen('ticket', 'needs_reply')}
      />
      <Tile
        label="New Inbox"
        tile={counts.newInbox}
        accent={counts.newInbox.count > 0}
        onClick={() => onOpen('chat', 'needs_reply')}
      />
      <div className="support-tile">
        <span className="support-tile-label">Waiting on customer</span>
        <strong className="support-tile-count">{counts.waiting}</strong>
        <span className="support-tile-sub">Desk replied last</span>
      </div>
      <div className="support-tile">
        <span className="support-tile-label">Resolved today</span>
        <strong className="support-tile-count">{counts.resolvedToday}</strong>
        <span className="support-tile-sub">Since midnight</span>
      </div>
    </div>
  );
}
