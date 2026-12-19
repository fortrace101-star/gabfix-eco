import { StatusChip } from '../../components/ui';
import {
  categoryLabel,
  rowTime,
  statusLabel,
  statusTone,
  waitingAge,
  type QueueItem,
  type QueueKind,
} from '../../lib/support-queue';
import type { QueueFilter } from './useSupportData';

const FILTER_LABELS: Record<QueueFilter, string> = {
  needs_reply: 'Needs reply',
  waiting: 'Waiting',
  resolved: 'Resolved',
  all: 'All',
};

const FILTERS: QueueFilter[] = ['needs_reply', 'waiting', 'resolved', 'all'];

function isUnread(item: QueueItem): boolean {
  if (!item.lastReadByStaffAt) return true;
  return new Date(item.lastMessageAt).getTime() > new Date(item.lastReadByStaffAt).getTime();
}

export function SupportQueue({
  kind,
  items,
  counts,
  filter,
  onFilter,
  search,
  onSearch,
  selectedId,
  onSelect,
  loading,
  waitingCount,
}: {
  kind: QueueKind;
  items: QueueItem[];
  counts: Record<QueueFilter, number>;
  filter: QueueFilter;
  onFilter: (filter: QueueFilter) => void;
  search: string;
  onSearch: (value: string) => void;
  selectedId: string | null;
  onSelect: (item: QueueItem) => void;
  loading: boolean;
  waitingCount: number;
}) {
  const now = new Date();
  return (
    <div className="support-queue">
      <div className="support-queue-filters" role="group" aria-label="Queue filters">
        {FILTERS.map((key) => (
          <button
            key={key}
            type="button"
            className={`tab${filter === key ? ' active' : ''}`}
            aria-pressed={filter === key}
            onClick={() => onFilter(key)}
          >
            {FILTER_LABELS[key]}
            <span>{counts[key]}</span>
          </button>
        ))}
        <input
          className="input support-search"
          type="search"
          value={search}
          placeholder="Search…"
          aria-label="Search this queue"
          onChange={(event) => onSearch(event.target.value)}
        />
      </div>

      {loading && items.length === 0 ? (
        <p className="page-loading" role="status">
          Loading…
        </p>
      ) : items.length === 0 ? (
        <div className="support-empty">
          {search.trim() ? (
            <>
              <p>No match for “{search.trim()}”</p>
              <button type="button" className="btn btn-small" onClick={() => onSearch('')}>
                Clear search
              </button>
            </>
          ) : filter === 'needs_reply' ? (
            kind === 'ticket' ? (
              <>
                <p>No tickets need a reply.</p>
                <p className="cell-sub">{waitingCount} waiting on customers</p>
              </>
            ) : (
              <p>No new messages.</p>
            )
          ) : kind === 'ticket' ? (
            <p>No tickets in this view.</p>
          ) : (
            <p>No conversations in this view.</p>
          )}
        </div>
      ) : (
        <ul className="support-list" aria-label={kind === 'ticket' ? 'Support tickets' : 'Support conversations'}>
          {items.map((item) => {
            const unread = isUnread(item);
            const active = item.id === selectedId;
            const age = filter === 'needs_reply' || item.needsReply ? waitingAge(item.waitingSince, now) : null;
            const badge = item.isNew
              ? 'NEW'
              : unread
                ? 'UNREAD'
                : null;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  className={`support-item${active ? ' support-item-active' : ''}${unread ? ' support-item-unread' : ''}`}
                  onClick={() => onSelect(item)}
                  aria-current={active ? 'true' : undefined}
                  aria-label={`${item.customerName}, ${item.needsReply ? 'needs reply' : statusLabel(item.status)}${age ? `, ${age.text}` : ''}`}
                >
                  <span className="support-item-top">
                    <span className="support-item-name">
                      {unread ? <span className="support-dot" aria-hidden="true" /> : null}
                      <strong>{item.customerName}</strong>
                    </span>
                    <span className="cell-sub">{rowTime(item.lastMessageAt, now)}</span>
                  </span>
                  <span className="support-item-preview">
                    {item.subject || item.lastMessage || 'No messages yet'}
                  </span>
                  <span className="support-item-meta">
                    {badge ? (
                      <em className={`support-unread${badge === 'UNREAD' ? ' support-unread-open' : ''}`}>
                        {badge}
                      </em>
                    ) : null}
                    <StatusChip label={statusLabel(item.status)} tone={statusTone(item.status)} />
                    <span className="cell-sub">
                      {item.reference} · {categoryLabel(item.category)}
                      {item.bookingReference ? ` · ${item.bookingReference}` : ''}
                    </span>
                  </span>
                  {age ? (
                    <span
                      className={`support-age${
                        age.tone === 'warn'
                          ? ' support-age-warn'
                          : age.tone === 'late'
                            ? ' support-age-late'
                            : ''
                      }`}
                    >
                      {age.text}
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
