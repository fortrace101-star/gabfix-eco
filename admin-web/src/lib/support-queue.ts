/**
 * One model for the Support page: tickets (GBT-) and customer chats (one per
 * customer) share the same queue, tiles, filters and thread view (support.md §5.3).
 */
export type QueueKind = 'ticket' | 'chat';
export type QueueStatus = 'open' | 'in_progress' | 'waiting_on_customer' | 'resolved';
export type QueueSender = 'customer' | 'staff';

export type QueueItem = {
  kind: QueueKind;
  id: string;
  reference: string;
  customerId: string;
  customerName: string;
  phone: string;
  subject: string | null;
  category: string;
  status: QueueStatus;
  bookingReference: string | null;
  lastMessageAt: string;
  lastMessage: string;
  lastSender: QueueSender;
  lastReadByStaffAt: string | null;
  /** Never opened by the desk (no read marker yet). */
  isNew: boolean;
  /** Not resolved and the last message came from the customer. */
  needsReply: boolean;
  /** Timestamp of the earliest unanswered customer message. */
  waitingSince: string | null;
  /** Chats only: last message newer than the desk read marker. */
  unread?: boolean;
};

const CATEGORY_LABELS: Record<string, string> = {
  general: 'General',
  booking: 'Booking',
  payment: 'Payment',
  payments: 'Payment',
  service: 'Service',
  cleaner: 'Cleaner',
  account: 'Account',
  app: 'App',
  other: 'Other',
};

export function categoryLabel(value: string | null | undefined): string {
  const key = (value ?? '').trim();
  if (!key) return 'Other';
  if (CATEGORY_LABELS[key]) return CATEGORY_LABELS[key];
  return key
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

const STATUS_LABELS: Record<QueueStatus, string> = {
  open: 'Open',
  in_progress: 'In progress',
  waiting_on_customer: 'Waiting on customer',
  resolved: 'Resolved',
};

export function statusLabel(status: QueueStatus): string {
  return STATUS_LABELS[status] ?? status;
}

export function statusTone(status: QueueStatus): 'warning' | 'info' | 'success' {
  if (status === 'open') return 'warning';
  if (status === 'resolved') return 'success';
  return 'info';
}

/**
 * Last sender and the start of the current customer wait, from messages sorted
 * newest first. `customerId` is the thread's customer profile id.
 */
export function senderSummary(
  messages: { sender_id: string; created_at: string }[],
  customerId: string,
): { lastSender: QueueSender; waitingSince: string | null } {
  const last = messages[0];
  if (!last) return { lastSender: 'staff', waitingSince: null };
  if (last.sender_id !== customerId) return { lastSender: 'staff', waitingSince: null };
  // Walk back over the unanswered customer messages; the oldest one is when
  // the desk started waiting on this reply.
  let waitingSince = last.created_at;
  for (const message of messages) {
    if (message.sender_id !== customerId) break;
    waitingSince = message.created_at;
  }
  return { lastSender: 'customer', waitingSince };
}

export type WaitingAge = {
  text: string;
  tone: 'neutral' | 'warn' | 'late';
};

export function waitingAge(sinceISO: string | null, now = new Date()): WaitingAge | null {
  if (!sinceISO) return null;
  const since = new Date(sinceISO).getTime();
  if (Number.isNaN(since)) return null;
  const minutes = Math.max(0, Math.floor((now.getTime() - since) / 60_000));
  if (minutes < 60) {
    return { text: `waiting ${minutes} min`, tone: 'neutral' };
  }
  if (minutes < 24 * 60) {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return {
      text: rest > 0 ? `waiting ${hours} h ${rest} min` : `waiting ${hours} h`,
      tone: 'warn',
    };
  }
  const days = Math.floor(minutes / (24 * 60));
  const hours = Math.floor((minutes % (24 * 60)) / 60);
  return {
    text: `Overdue · waiting ${days} d${hours > 0 ? ` ${hours} h` : ''}`,
    tone: 'late',
  };
}

/** Compact row timestamp: 10:42 today, Yest., or a short date. */
export function rowTime(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
  if (sameDay(date, now)) {
    return date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(date, yesterday)) return 'Yest.';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

export function sortByNeedsReply(items: QueueItem[]): QueueItem[] {
  const rank = (item: QueueItem) => {
    if (item.needsReply && item.isNew) return 0;
    if (item.needsReply) return 1;
    return 2;
  };
  return [...items].sort((a, b) => {
    const byRank = rank(a) - rank(b);
    if (byRank !== 0) return byRank;
    if (a.needsReply && b.needsReply) {
      // Oldest unanswered first.
      return (a.waitingSince ?? a.lastMessageAt).localeCompare(b.waitingSince ?? b.lastMessageAt);
    }
    return b.lastMessageAt.localeCompare(a.lastMessageAt);
  });
}
