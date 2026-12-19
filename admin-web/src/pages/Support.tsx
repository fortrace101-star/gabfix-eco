import { useEffect, useMemo, useRef, useState } from 'react';

import { Button, PageHeader } from '../components/ui';
import type { SupportFocus } from '../lib/notification-routes';
import {
  categoryLabel,
  sortByNeedsReply,
  type QueueItem,
  type QueueKind,
} from '../lib/support-queue';
import { AttentionStrip } from './support/AttentionStrip';
import { SupportQueue } from './support/SupportQueue';
import { SupportThread } from './support/SupportThread';
import { useSupportData, type QueueFilter } from './support/useSupportData';

const TABS: { kind: QueueKind; label: string }[] = [
  { kind: 'ticket', label: 'Tickets' },
  { kind: 'chat', label: 'Inbox' },
];

export function SupportPage({
  notify,
  refreshKey,
  focus,
  onFocusHandled,
  onNeedsReplyCount,
}: {
  notify: (message: string) => void;
  refreshKey?: number;
  focus?: SupportFocus | null;
  onFocusHandled?: () => void;
  onNeedsReplyCount?: (count: number) => void;
}) {
  const data = useSupportData({
    refreshKey,
    focus: focus ?? null,
    onFocusHandled,
    notify,
    onNeedsReplyCount,
  });
  const [tab, setTab] = useState<QueueKind>('ticket');
  const [filter, setFilter] = useState<QueueFilter>('needs_reply');
  const [search, setSearch] = useState('');
  const initialized = useRef(false);
  const tabRefs = useRef<Record<QueueKind, HTMLButtonElement | null>>({ ticket: null, chat: null });

  // Default tab (support.md §4.2): more new items wins, tie goes to Tickets;
  // both zero opens Inbox with All.
  useEffect(() => {
    if (!data.loaded || initialized.current) return;
    initialized.current = true;
    const newTickets = data.counts.newTickets.count;
    const newInbox = data.counts.newInbox.count;
    if (newTickets === 0 && newInbox === 0) {
      setTab('chat');
      setFilter('all');
    } else {
      setTab(newInbox > newTickets ? 'chat' : 'ticket');
      setFilter('needs_reply');
    }
  }, [data.loaded, data.counts.newInbox.count, data.counts.newTickets.count]);

  const tabItems = useMemo(
    () => (tab === 'ticket' ? data.tickets : data.conversations),
    [data.conversations, data.tickets, tab],
  );

  const visibleItems = useMemo(() => {
    const term = search.trim().toLowerCase();
    const byFilter = tabItems.filter((item) => {
      if (filter === 'needs_reply') return item.needsReply;
      if (filter === 'waiting') return item.status !== 'resolved' && item.lastSender === 'staff';
      if (filter === 'resolved') return item.status === 'resolved';
      return true;
    });
    const bySearch = term
      ? byFilter.filter((item) =>
          [
            item.customerName,
            item.reference,
            item.subject ?? '',
            item.lastMessage,
            categoryLabel(item.category),
            item.phone,
          ]
            .join(' ')
            .toLowerCase()
            .includes(term),
        )
      : byFilter;
    if (filter === 'waiting') {
      return [...bySearch].sort((a, b) => a.lastMessageAt.localeCompare(b.lastMessageAt));
    }
    if (filter === 'resolved') {
      return [...bySearch].sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
    }
    return sortByNeedsReply(bySearch);
  }, [filter, search, tabItems]);

  const activeError = tab === 'ticket' ? data.ticketError : data.chatError;
  const activeLoading = tab === 'ticket' ? data.ticketsLoading : data.chatsLoading;
  const tabCount = data.countsByKind[tab];
  const selectedId = data.selected?.kind === tab ? data.selected.id : null;
  const waitingCount =
    tab === 'ticket'
      ? data.tickets.filter((item) => item.status !== 'resolved' && item.lastSender === 'staff').length
      : data.conversations.filter((item) => item.status !== 'resolved' && item.lastSender === 'staff').length;

  const onTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    const order = TABS.map((entry) => entry.kind);
    const current = order.indexOf(tab);
    let next = current;
    if (event.key === 'ArrowRight') next = (current + 1) % order.length;
    else if (event.key === 'ArrowLeft') next = (current - 1 + order.length) % order.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = order.length - 1;
    else return;
    event.preventDefault();
    const nextKind = order[next];
    setTab(nextKind);
    setFilter('needs_reply');
    tabRefs.current[nextKind]?.focus();
  };

  const selectItem = (item: QueueItem) => void data.select(item);

  return (
    <div className="page">
      <PageHeader
        eyebrow="Workspace"
        title="Support"
        subtitle="Replies reach the app immediately. Tickets and Inbox share one queue; open a thread to mark it read."
        actions={
          <Button
            icon="refresh"
            disabled={data.chatsLoading || data.ticketsLoading}
            onClick={() => void data.refresh()}
          >
            {data.chatsLoading || data.ticketsLoading ? 'Refreshing…' : 'Reload'}
          </Button>
        }
      />

      <AttentionStrip
        counts={data.counts}
        onOpen={(kind, nextFilter) => {
          setTab(kind);
          setFilter(nextFilter);
          setSearch('');
        }}
      />

      {activeError ? (
        <section className="card restricted" role="alert">
          <h2>Could not load {tab === 'ticket' ? 'tickets' : 'conversations'}</h2>
          <p>{activeError}</p>
          <Button
            variant="primary"
            onClick={() => void (tab === 'ticket' ? data.refreshTickets() : data.refreshChats())}
          >
            Try again
          </Button>
        </section>
      ) : (
        <>
          <div className="tab-row" role="tablist" aria-label="Support views">
            {TABS.map((entry) => {
              const needs =
                entry.kind === 'ticket' ? data.counts.ticketNeedsReply : data.counts.chatNeedsReply;
              const active = tab === entry.kind;
              return (
                <button
                  key={entry.kind}
                  ref={(node) => {
                    tabRefs.current[entry.kind] = node;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  tabIndex={active ? 0 : -1}
                  className={`tab${active ? ' active' : ''}`}
                  onClick={() => {
                    setTab(entry.kind);
                    setFilter('needs_reply');
                    setSearch('');
                  }}
                  onKeyDown={onTabKeyDown}
                >
                  {entry.label} <span>{needs}</span>
                </button>
              );
            })}
          </div>

          <div
            className={`support-workspace${data.selected ? ' support-workspace-thread-open' : ''}`}
            role="tabpanel"
            aria-label={tab === 'ticket' ? 'Tickets' : 'Inbox'}
          >
            <div className="support-workspace-queue">
              <SupportQueue
                kind={tab}
                items={visibleItems}
                counts={tabCount}
                filter={filter}
                onFilter={setFilter}
                search={search}
                onSearch={setSearch}
                selectedId={selectedId}
                onSelect={selectItem}
                loading={activeLoading}
                waitingCount={waitingCount}
              />
            </div>
            <div className="support-workspace-thread">
              <SupportThread
                item={data.selected}
                messages={data.messages}
                loading={data.threadLoading}
                error={data.threadError}
                reply={data.reply}
                onReplyChange={data.setReply}
                onSend={() => void data.sendReply()}
                sending={data.sending}
                formError={data.formError}
                onStatus={(status) => void data.changeStatus(status)}
                onMarkUnread={() => void data.parkUnread()}
                onBack={data.selected ? data.clearSelection : undefined}
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
