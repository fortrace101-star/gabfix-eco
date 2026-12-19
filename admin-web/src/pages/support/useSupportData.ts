import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  loadSupportMessages,
  loadSupportQueue,
  markSupportRead,
  markSupportUnread,
  sendSupportReply,
  updateSupportStatus,
  type SupportConversation,
  type SupportStatus,
} from '../../lib/support';
import type { QueueItem, QueueKind, QueueStatus } from '../../lib/support-queue';
import {
  loadTicketMessages,
  loadTickets,
  markTicketRead,
  markTicketUnread,
  replyToTicket,
  setTicketStatus,
  type SupportTicket,
  type TicketStatus,
} from '../../lib/tickets';
import type { SupportFocus } from '../../lib/notification-routes';

export type ThreadMessage = {
  id: string;
  body: string;
  createdAt: string;
  mine: boolean;
  senderName: string;
  attachments?: { path: string; url: string }[];
};

export type QueueFilter = 'needs_reply' | 'waiting' | 'resolved' | 'all';

export type AttentionTile = {
  count: number;
  oldest: string | null;
};

export type SupportCounts = {
  newTickets: AttentionTile;
  newInbox: AttentionTile;
  waiting: number;
  resolvedToday: number;
  ticketNeedsReply: number;
  chatNeedsReply: number;
};

const oldest = (items: QueueItem[]): string | null => {
  const times = items
    .map((item) => item.waitingSince ?? item.lastMessageAt)
    .filter(Boolean)
    .sort();
  return times[0] ?? null;
};

export function useSupportData({
  refreshKey,
  focus,
  onFocusHandled,
  notify,
  onNeedsReplyCount,
}: {
  refreshKey?: number;
  focus: SupportFocus | null;
  onFocusHandled?: () => void;
  notify: (message: string) => void;
  onNeedsReplyCount?: (count: number) => void;
}) {
  const [conversations, setConversations] = useState<SupportConversation[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [chatsLoading, setChatsLoading] = useState(false);
  const [ticketsLoading, setTicketsLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [ticketError, setTicketError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const [selection, setSelection] = useState<SupportFocus | null>(null);
  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const [threadLoading, setThreadLoading] = useState(false);
  const [threadError, setThreadError] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  const [sending, setSending] = useState(false);
  const [formError, setFormError] = useState('');

  const pendingFocus = useRef<SupportFocus | null>(null);

  const refreshChats = useCallback(async () => {
    setChatsLoading(true);
    try {
      setConversations(await loadSupportQueue());
      setChatError(null);
    } catch (error) {
      setChatError(error instanceof Error ? error.message : 'Could not read support chats.');
    } finally {
      setChatsLoading(false);
    }
  }, []);

  const refreshTickets = useCallback(async () => {
    setTicketsLoading(true);
    try {
      setTickets(await loadTickets());
      setTicketError(null);
    } catch (error) {
      setTicketError(error instanceof Error ? error.message : 'Could not read tickets.');
    } finally {
      setTicketsLoading(false);
    }
  }, []);

  const refresh = useCallback(async () => {
    await Promise.all([refreshChats(), refreshTickets()]);
    setLoaded(true);
  }, [refreshChats, refreshTickets]);

  useEffect(() => {
    void refresh();
  }, [refresh, refreshKey]);

  const allItems = useMemo<QueueItem[]>(
    () => [...tickets, ...conversations],
    [tickets, conversations],
  );

  const selected = useMemo(
    () =>
      selection
        ? allItems.find((item) => item.kind === selection.kind && item.id === selection.id) ?? null
        : null,
    [allItems, selection],
  );

  // Selecting marks the thread read; loading the page never does (support.md §4.7).
  const select = useCallback(
    async (item: QueueItem, options?: { fromAutoFocus?: boolean }) => {
      setSelection({ kind: item.kind, id: item.id });
      setReply('');
      setFormError('');
      setThreadError(null);
      if (item.kind === 'ticket') {
        if (item.isNew) {
          try {
            await markTicketRead(item.id);
            setTickets((current) =>
              current.map((row) =>
                row.id === item.id
                  ? { ...row, isNew: false, lastReadByStaffAt: new Date().toISOString() }
                  : row,
              ),
            );
          } catch {
            // A read receipt is not worth blocking the thread for.
          }
        }
      } else if (item.unread || item.isNew) {
        try {
          await markSupportRead(item.id);
          setConversations((current) =>
            current.map((row) =>
              row.id === item.id
                ? { ...row, unread: false, isNew: false, lastReadByStaffAt: new Date().toISOString() }
                : row,
            ),
          );
        } catch {
          // A read receipt is not worth blocking the thread for.
        }
      }
      if (options?.fromAutoFocus) return;
    },
    [],
  );

  // A link from Customers or a notification opens that thread once it is loaded.
  useEffect(() => {
    if (focus) {
      pendingFocus.current = focus;
      onFocusHandled?.();
    }
    const wanted = pendingFocus.current;
    if (!wanted) return;
    const found = allItems.find((item) => item.kind === wanted.kind && item.id === wanted.id);
    if (!found) return;
    pendingFocus.current = null;
    setSelection({ kind: wanted.kind, id: wanted.id });
    setReply('');
    setFormError('');
    setThreadError(null);
    if (wanted.kind === 'ticket' && found.isNew) {
      void markTicketRead(found.id)
        .then(() =>
          setTickets((current) =>
            current.map((row) =>
              row.id === found.id
                ? { ...row, isNew: false, lastReadByStaffAt: new Date().toISOString() }
                : row,
            ),
          ),
        )
        .catch(() => undefined);
    } else if (wanted.kind === 'chat' && (found.unread || found.isNew)) {
      void markSupportRead(found.id)
        .then(() =>
          setConversations((current) =>
            current.map((row) =>
              row.id === found.id
                ? { ...row, unread: false, isNew: false, lastReadByStaffAt: new Date().toISOString() }
                : row,
            ),
          ),
        )
        .catch(() => undefined);
    }
  }, [focus, onFocusHandled, allItems]);

  // Load the selected thread.
  useEffect(() => {
    if (!selection) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    setThreadLoading(true);
    setThreadError(null);
    const load =
      selection.kind === 'ticket'
        ? loadTicketMessages(selection.id)
        : loadSupportMessages(selection.id).then((rows) => rows as ThreadMessage[]);
    load
      .then((thread) => {
        if (!cancelled) setMessages(thread as ThreadMessage[]);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setThreadError(error instanceof Error ? error.message : 'Could not open that thread.');
        }
      })
      .finally(() => {
        if (!cancelled) setThreadLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selection, refreshKey]);

  const reloadThread = useCallback(async () => {
    if (!selection) return;
    try {
      const thread =
        selection.kind === 'ticket'
          ? await loadTicketMessages(selection.id)
          : ((await loadSupportMessages(selection.id)) as ThreadMessage[]);
      setMessages(thread as ThreadMessage[]);
    } catch (error) {
      setThreadError(error instanceof Error ? error.message : 'Could not open that thread.');
    }
  }, [selection]);

  const sendReply = useCallback(async () => {
    if (!selected) return;
    if (!reply.trim()) return;
    setSending(true);
    setFormError('');
    try {
      if (selected.kind === 'ticket') {
        await replyToTicket(selected.id, reply);
        setReply('');
        await reloadThread();
        await refreshTickets();
        notify(`Reply sent on ${selected.reference}.`);
      } else {
        await sendSupportReply(selected.id, reply);
        setReply('');
        await reloadThread();
        await refreshChats();
        notify(`Reply sent to ${selected.customerName}.`);
      }
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Could not send that reply.');
    } finally {
      setSending(false);
    }
  }, [notify, refreshChats, refreshTickets, reloadThread, reply, selected]);

  const changeStatus = useCallback(
    async (status: QueueStatus) => {
      if (!selected) return;
      try {
        if (selected.kind === 'ticket') {
          await setTicketStatus(selected.id, status as TicketStatus);
          await refreshTickets();
        } else {
          await updateSupportStatus(selected.id, status as SupportStatus);
          await refreshChats();
        }
        notify(`${selected.kind === 'ticket' ? selected.reference : selected.customerName} · ${status.replace(/_/g, ' ')}.`);
      } catch (error) {
        notify(error instanceof Error ? error.message : 'Could not change that thread.');
      }
    },
    [notify, refreshChats, refreshTickets, selected],
  );

  const parkUnread = useCallback(async () => {
    if (!selected) return;
    try {
      if (selected.kind === 'ticket') {
        await markTicketUnread(selected.id);
        await refreshTickets();
      } else {
        await markSupportUnread(selected.id);
        await refreshChats();
      }
      setSelection(null);
      notify('Marked unread.');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not mark that thread unread.');
    }
  }, [notify, refreshChats, refreshTickets, selected]);

  const counts = useMemo<SupportCounts>(() => {
    const newTickets = tickets.filter((item) => item.isNew);
    const newInbox = conversations.filter((item) => item.isNew || item.unread);
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const resolvedToday = allItems.filter(
      (item) =>
        item.status === 'resolved' && new Date(item.lastMessageAt).getTime() >= startOfToday.getTime(),
    ).length;
    const waiting = allItems.filter(
      (item) => item.status !== 'resolved' && item.lastSender === 'staff',
    ).length;
    return {
      newTickets: { count: newTickets.length, oldest: oldest(newTickets) },
      newInbox: { count: newInbox.length, oldest: oldest(newInbox) },
      waiting,
      resolvedToday,
      ticketNeedsReply: tickets.filter((item) => item.needsReply).length,
      chatNeedsReply: conversations.filter((item) => item.needsReply).length,
    };
  }, [allItems, conversations, tickets]);

  useEffect(() => {
    onNeedsReplyCount?.(counts.ticketNeedsReply + counts.chatNeedsReply);
  }, [counts.chatNeedsReply, counts.ticketNeedsReply, onNeedsReplyCount]);

  const countsByKind: Record<QueueKind, Record<QueueFilter, number>> = useMemo(
    () => ({
      ticket: {
        needs_reply: counts.ticketNeedsReply,
        waiting: tickets.filter((item) => item.status !== 'resolved' && item.lastSender === 'staff').length,
        resolved: tickets.filter((item) => item.status === 'resolved').length,
        all: tickets.length,
      },
      chat: {
        needs_reply: counts.chatNeedsReply,
        waiting: conversations.filter((item) => item.status !== 'resolved' && item.lastSender === 'staff').length,
        resolved: conversations.filter((item) => item.status === 'resolved').length,
        all: conversations.length,
      },
    }),
    [counts.chatNeedsReply, counts.ticketNeedsReply, conversations, tickets],
  );

  return {
    loaded,
    tickets,
    conversations,
    counts,
    countsByKind,
    selected,
    selection,
    messages,
    threadLoading,
    threadError,
    reply,
    setReply,
    sending,
    formError,
    chatsLoading,
    ticketsLoading,
    chatError,
    ticketError,
    refresh,
    refreshChats,
    refreshTickets,
    select,
    sendReply,
    changeStatus,
    parkUnread,
    clearSelection: () => setSelection(null),
  };
}
