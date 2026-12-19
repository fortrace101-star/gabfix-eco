import { useEffect, useRef } from 'react';

import { Icon } from '../../components/Icon';
import { Button, EmptyState, StatusChip } from '../../components/ui';
import { formatDateTime } from '../../lib/format';
import {
  categoryLabel,
  statusLabel,
  statusTone,
  waitingAge,
  type QueueItem,
  type QueueStatus,
} from '../../lib/support-queue';
import type { ThreadMessage } from './useSupportData';

export function SupportThread({
  item,
  messages,
  loading,
  error,
  reply,
  onReplyChange,
  onSend,
  sending,
  formError,
  onStatus,
  onMarkUnread,
  onBack,
}: {
  item: QueueItem | null;
  messages: ThreadMessage[];
  loading: boolean;
  error: string | null;
  reply: string;
  onReplyChange: (value: string) => void;
  onSend: () => void;
  sending: boolean;
  formError: string;
  onStatus: (status: QueueStatus) => void;
  onMarkUnread: () => void;
  onBack?: () => void;
}) {
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const messageCount = messages.length;
  const itemId = item?.id;

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'nearest' });
  }, [itemId, messageCount]);

  if (!item) {
    return (
      <div className="support-thread">
        <EmptyState
          icon="messages"
          title="Pick a thread"
          detail="Opening Support never marks anything read. Choose a row in the queue to read it and reply."
        />
      </div>
    );
  }

  const age = item.needsReply ? waitingAge(item.waitingSince) : null;
  const stateText =
    item.status === 'resolved'
      ? 'Resolved'
      : item.needsReply
        ? `Needs reply${age ? ` · ${age.text}` : ''}`
        : 'Waiting on customer';

  return (
    <div className="support-thread">
      {onBack ? (
        <button type="button" className="support-back btn btn-small" onClick={onBack}>
          ← Back to queue
        </button>
      ) : null}

      <header className="support-thread-head">
        <div>
          <h3>
            {item.kind === 'ticket' ? item.subject || 'Support ticket' : item.customerName}
          </h3>
          <p className="cell-sub">
            {item.kind === 'ticket' ? `${item.customerName} · ` : ''}
            {item.phone ? (
              <a href={`tel:${item.phone}`}>{item.phone}</a>
            ) : (
              'No phone'
            )}{' '}
            · {item.reference} · {categoryLabel(item.category)}
            {item.bookingReference ? ` · ${item.bookingReference}` : ''}
          </p>
          <p className="cell-sub support-state">
            {item.isNew ? 'NEW · ' : ''}
            {stateText}
          </p>
        </div>
        <StatusChip label={statusLabel(item.status)} tone={statusTone(item.status)} />
      </header>

      <div className="support-messages" aria-live="polite">
        {error ? (
          <p className="form-error" role="alert">
            <Icon name="alert" size={14} />
            {error}
          </p>
        ) : loading && messages.length === 0 ? (
          <p className="page-loading" role="status">
            Opening the thread…
          </p>
        ) : messages.length === 0 ? (
          <p className="cell-sub">
            {item.kind === 'ticket' ? 'No messages on this ticket yet.' : 'No messages in this thread yet.'}
          </p>
        ) : (
          messages.map((message) => (
            <div
              key={message.id}
              className={`support-bubble ${message.mine ? 'support-bubble-mine' : ''}`}
            >
              <span className="support-bubble-meta">
                {message.mine ? 'You' : message.senderName} · {formatDateTime(message.createdAt)}
              </span>
              <p>{message.body}</p>
              {message.attachments && message.attachments.length > 0 ? (
                <span className="support-item-meta">
                  {message.attachments.map((attachment) => (
                    <a
                      key={attachment.path}
                      href={attachment.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      View attachment
                    </a>
                  ))}
                </span>
              ) : null}
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>

      <div className="support-compose">
        <textarea
          className="textarea"
          rows={3}
          value={reply}
          placeholder={`Reply to ${item.customerName}… (Ctrl+Enter sends)`}
          aria-label="Reply to the customer"
          onChange={(event) => onReplyChange(event.target.value)}
          onKeyDown={(event) => {
            if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
              event.preventDefault();
              if (reply.trim() && !sending) onSend();
            }
          }}
        />
        <div className="support-compose-actions">
          <div className="row-actions">
            {item.kind === 'ticket' ? (
              <>
                {item.status === 'open' ? (
                  <Button className="btn-small" onClick={() => onStatus('in_progress')}>
                    Mark in progress
                  </Button>
                ) : null}
                {item.status !== 'resolved' ? (
                  <Button className="btn-small" icon="check" onClick={() => onStatus('resolved')}>
                    Resolve ticket
                  </Button>
                ) : (
                  <Button className="btn-small" icon="refresh" onClick={() => onStatus('open')}>
                    Reopen
                  </Button>
                )}
              </>
            ) : (
              <>
                {item.status !== 'resolved' ? (
                  <Button className="btn-small" icon="check" onClick={() => onStatus('resolved')}>
                    Mark resolved
                  </Button>
                ) : (
                  <Button className="btn-small" icon="refresh" onClick={() => onStatus('open')}>
                    Reopen
                  </Button>
                )}
                {item.status === 'open' ? (
                  <Button className="btn-small" onClick={() => onStatus('waiting_on_customer')}>
                    Waiting on customer
                  </Button>
                ) : null}
              </>
            )}
            <Button className="btn-small" onClick={onMarkUnread}>
              Mark unread
            </Button>
          </div>
          <Button
            variant="primary"
            icon="messages"
            disabled={sending || reply.trim().length === 0}
            onClick={onSend}
          >
            {sending ? 'Sending…' : 'Send reply'}
          </Button>
        </div>
        {formError ? (
          <p className="form-error" role="alert">
            <Icon name="alert" size={14} />
            {formError}
          </p>
        ) : null}
      </div>
    </div>
  );
}
