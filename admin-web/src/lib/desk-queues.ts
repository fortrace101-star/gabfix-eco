import type { Booking, CashCollection, OperationsSettings, Payment, PendingHandover, PageId } from '../types';
import { cashOlderThan } from '../data';
import type { SupportTicket } from './tickets';

export type DeskQueueTone = 'danger' | 'warning' | 'success' | 'info';

export type DeskQueueRow = {
  id: string;
  label: string;
  count: number;
  tone: DeskQueueTone;
  page: PageId;
  /** ISO timestamp of the oldest waiting item, or null. */
  oldestAt: string | null;
  /** Up to three items to show when the row expands. */
  items?: { id: string; label: string }[];
};

export type DeskQueueInput = {
  bookings: Booking[];
  payments: Payment[];
  cash: CashCollection[];
  pendingHandovers: PendingHandover[];
  tickets: SupportTicket[];
  settings: Pick<OperationsSettings, 'notifyUnassigned' | 'notifyFailedPayment' | 'cashReminderHours'>;
  today: string;
  /** Optional counts from backend queues not loaded on every page. */
  approvalsCount?: number;
  quotesCount?: number;
  costsCount?: number;
  inboxNeedingReply?: number;
  lowRatingsCount?: number;
};

/** Minutes between an ISO timestamp and now. */
function minutesBetween(iso: string, now = new Date()): number {
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return 0;
  return Math.max(0, Math.floor((now.getTime() - time) / 60_000));
}

export function ageTone(minutes: number): 'neutral' | 'warn' | 'late' {
  if (minutes < 60) return 'neutral';
  if (minutes < 24 * 60) return 'warn';
  return 'late';
}

export function ageLabel(iso: string | null, now = new Date()): string {
  if (!iso) return '';
  const minutes = minutesBetween(iso, now);
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 24 * 60) {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return rest > 0 ? `${hours} h ${rest} min` : `${hours} h`;
  }
  const days = Math.floor(minutes / (24 * 60));
  const hours = Math.floor((minutes % (24 * 60)) / 60);
  return hours > 0 ? `${days} d ${hours} h` : `${days} d`;
}

/**
 * Build the desk queue rows in priority order (customers first, then jobs,
 * then money, then paperwork). Counts are real counts; oldestAt is the oldest
 * waiting item so the rail can show an age.
 */
export function buildDeskQueues(input: DeskQueueInput): DeskQueueRow[] {
  const { bookings, payments, cash, pendingHandovers, tickets, settings, today } = input;
  const rows: DeskQueueRow[] = [];

  // 1. New tickets (active, needing a reply).
  const activeTickets = tickets.filter((ticket) => ticket.status !== 'resolved');
  if (activeTickets.length) {
    const oldest = activeTickets.reduce<string | null>((acc, ticket) => {
      if (!acc) return ticket.lastMessageAt;
      return ticket.lastMessageAt < acc ? ticket.lastMessageAt : acc;
    }, null);
    rows.push({
      id: 'tickets',
      label: 'New tickets',
      count: activeTickets.length,
      tone: 'danger',
      page: 'support',
      oldestAt: oldest,
      items: activeTickets.slice(0, 3).map((ticket) => ({
        id: ticket.id,
        label: `${ticket.customerName} · ${ticket.subject}`,
      })),
    });
  }

  // 2. New Inbox messages (chats needing a reply). Count comes from nav badges or
  //    is 0 when not loaded; we keep the row only when a count is provided.
  const inboxCount = input.inboxNeedingReply ?? 0;
  if (inboxCount > 0) {
    rows.push({
      id: 'inbox',
      label: 'New Inbox messages',
      count: inboxCount,
      tone: 'warning',
      page: 'support',
      oldestAt: null,
    });
  }

  // 3. Jobs need a cleaner: Pending or Confirmed, no crew, today or later.
  const unassigned = settings.notifyUnassigned
    ? bookings.filter(
        (booking) =>
          (booking.status === 'Pending' || booking.status === 'Confirmed') &&
          !booking.cleanerId &&
          booking.dateISO >= today,
      )
    : [];
  if (unassigned.length) {
    const oldest = unassigned.reduce<string | null>((acc, booking) => {
      const when = `${booking.dateISO}T${booking.time}`;
      if (!acc) return when;
      return when < acc ? when : acc;
    }, null);
    rows.push({
      id: 'unassigned',
      label: 'Jobs need a cleaner',
      count: unassigned.length,
      tone: 'warning',
      page: 'bookings',
      oldestAt: oldest,
      items: unassigned.slice(0, 3).map((booking) => ({
        id: booking.id,
        label: `${booking.id} · ${booking.dateISO} ${booking.time}`,
      })),
    });
  }

  // 4. Approvals (bookings awaiting confirmation + cancellation requests).
  const approvalsCount = input.approvalsCount ?? 0;
  if (approvalsCount > 0) {
    rows.push({
      id: 'approvals',
      label: 'Approvals waiting',
      count: approvalsCount,
      tone: 'warning',
      page: 'approvals',
      oldestAt: null,
    });
  }

  // 5. Failed payments (last 7 days).
  const failedPayments = settings.notifyFailedPayment
    ? payments.filter((payment) => payment.status === 'Failed')
    : [];
  if (failedPayments.length) {
    const oldest = failedPayments.reduce<string | null>((acc, payment) => {
      const when = payment.dateISO;
      if (!acc) return when;
      return when < acc ? when : acc;
    }, null);
    rows.push({
      id: 'failed-payments',
      label: 'Failed payments',
      count: failedPayments.length,
      tone: 'danger',
      page: 'payments',
      oldestAt: oldest,
      items: failedPayments.slice(0, 3).map((payment) => ({
        id: payment.id,
        label: `${payment.bookingId} · ${payment.method}`,
      })),
    });
  }

  // 6. Cash: disputes, handovers awaiting approval, unremitted past cashReminderHours.
  const cashDisputes = cash.filter((entry) => entry.dispute);
  if (cashDisputes.length) {
    rows.push({
      id: 'cash-disputes',
      label: 'Cash disputes',
      count: cashDisputes.length,
      tone: 'danger',
      page: 'cash',
      oldestAt: null,
      items: cashDisputes.slice(0, 3).map((entry) => ({ id: entry.id, label: entry.cleaner })),
    });
  }
  if (pendingHandovers.length) {
    rows.push({
      id: 'cash-handovers',
      label: 'Cash handovers',
      count: pendingHandovers.length,
      tone: 'warning',
      page: 'cash',
      oldestAt: null,
      items: pendingHandovers.slice(0, 3).map((handover) => ({
        id: handover.id,
        label: `${handover.cleaner} · ${handover.amount}`,
      })),
    });
  }
  const cashOverdueEntries = cash.filter(
    (entry) =>
      !entry.remitted &&
      entry.amountDue > 0 &&
      cashOlderThan(entry.confirmedOn, settings.cashReminderHours),
  );
  if (cashOverdueEntries.length) {
    const oldest = cashOverdueEntries.reduce<string | null>((acc, entry) => {
      if (!acc) return entry.confirmedOn;
      return entry.confirmedOn < acc ? entry.confirmedOn : acc;
    }, null);
    rows.push({
      id: 'cash-overdue',
      label: 'Unremitted cash',
      count: cashOverdueEntries.length,
      tone: 'danger',
      page: 'cash',
      oldestAt: oldest,
    });
  }

  // 7. Quotes to invoice.
  const quotesCount = input.quotesCount ?? 0;
  if (quotesCount > 0) {
    rows.push({
      id: 'quotes',
      label: 'Quotes to invoice',
      count: quotesCount,
      tone: 'warning',
      page: 'quotes',
      oldestAt: null,
    });
  }

  // 8. Job costs to approve.
  const costsCount = input.costsCount ?? 0;
  if (costsCount > 0) {
    rows.push({
      id: 'costs',
      label: 'Job costs to approve',
      count: costsCount,
      tone: 'warning',
      page: 'costs',
      oldestAt: null,
    });
  }

  // 9. Balances overdue (non-cancelled, due before today).
  const overdueBalances = bookings.filter(
    (booking) =>
      booking.payment === 'Balance due' &&
      booking.dateISO < today &&
      booking.status !== 'Cancelled',
  );
  if (overdueBalances.length) {
    const oldest = overdueBalances.reduce<string | null>((acc, booking) => {
      if (!acc) return booking.dateISO;
      return booking.dateISO < acc ? booking.dateISO : acc;
    }, null);
    rows.push({
      id: 'balances',
      label: 'Balances overdue',
      count: overdueBalances.length,
      tone: 'warning',
      page: 'bookings',
      oldestAt: oldest,
    });
  }

  // 10. Low ratings needing follow-up (last 7 days, rating <= 2, not followed up).
  const lowRatingsCount = input.lowRatingsCount ?? 0;
  if (lowRatingsCount > 0) {
    rows.push({
      id: 'low-ratings',
      label: 'Low ratings to follow up',
      count: lowRatingsCount,
      tone: 'danger',
      page: 'overview',
      oldestAt: null,
    });
  }

  return rows;
}

/**
 * Build the hero sentence from queue rows: "4 jobs need a cleaner · 3 tickets
 * waiting". Returns "All caught up" when nothing waits.
 */
export function buildHeroSentence(rows: DeskQueueRow[]): string {
  const parts: string[] = [];
  const tickets = rows.find((row) => row.id === 'tickets');
  if (tickets) parts.push(`${tickets.count} ticket${tickets.count === 1 ? '' : 's'} waiting`);
  const unassigned = rows.find((row) => row.id === 'unassigned');
  if (unassigned) parts.push(`${unassigned.count} job${unassigned.count === 1 ? '' : 's'} need a cleaner`);
  const failed = rows.find((row) => row.id === 'failed-payments');
  if (failed) parts.push(`${failed.count} failed payment${failed.count === 1 ? '' : 's'}`);
  const cashItems =
    (rows.find((row) => row.id === 'cash-disputes')?.count ?? 0) +
    (rows.find((row) => row.id === 'cash-overdue')?.count ?? 0);
  if (cashItems) parts.push(`${cashItems} cash item${cashItems === 1 ? '' : 's'} overdue`);
  return parts.length ? parts.join(' · ') : 'All caught up';
}
