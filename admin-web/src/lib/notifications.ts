import type { Booking, CashCollection, OperationsSettings, Payment, PendingHandover, PageId } from '../types';
import { formatDate, ugx } from './format';

/**
 * The bell used a fixed sample list, so it could say “2 jobs are still
 * unassigned” on a week with none. These alerts are derived from the rows the
 * console already loads; the owner's settings decide whether the two optional
 * groups (unassigned jobs, failed payments) appear.
 */
export type DeskNotification = {
  id: string;
  title: string;
  detail: string;
  tone: 'warning' | 'danger' | 'success';
  page: PageId;
};

export type DeskAlertInput = {
  bookings: Booking[];
  payments: Payment[];
  cash: CashCollection[];
  pendingHandovers: PendingHandover[];
  settings: Pick<OperationsSettings, 'notifyUnassigned' | 'notifyFailedPayment' | 'cashReminderHours'>;
  /** The desk's local calendar day (`YYYY-MM-DD`). */
  today: string;
};

/** Only groups of three reach the popover; the nav badge carries the full count. */
const LIMIT_PER_GROUP = 3;
const TOTAL_LIMIT = 8;

const cashOverdue = (confirmedOn: string, hours: number, today: string): boolean => {
  const confirmed = new Date(`${confirmedOn}T12:00:00+03:00`).getTime();
  const now = new Date(`${today}T18:00:00+03:00`).getTime();
  return now - confirmed > hours * 60 * 60 * 1000;
};

export function buildDeskNotifications(input: DeskAlertInput): DeskNotification[] {
  const { bookings, payments, cash, pendingHandovers, settings, today } = input;
  const alerts: DeskNotification[] = [];

  // Danger: money that does not match, cash overdue, failed charges.
  for (const entry of cash) {
    if (!entry.dispute) continue;
    alerts.push({
      id: `dispute:${entry.id}`,
      title: 'Cash dispute open',
      detail: `${entry.cleaner} · ${entry.dispute}`,
      tone: 'danger',
      page: 'cash',
    });
  }

  let overdue = 0;
  for (const entry of cash) {
    if (overdue >= LIMIT_PER_GROUP) break;
    if (entry.remitted || entry.amountDue <= 0) continue;
    if (!cashOverdue(entry.confirmedOn, settings.cashReminderHours, today)) continue;
    overdue += 1;
    alerts.push({
      id: `cash-overdue:${entry.id}`,
      title: `Cash not remitted for over ${settings.cashReminderHours} h`,
      detail: `${entry.cleaner} · ${ugx(entry.amountDue)} confirmed ${formatDate(entry.confirmedOn)}`,
      tone: 'danger',
      page: 'cash',
    });
  }

  if (settings.notifyFailedPayment) {
    let failed = 0;
    for (const payment of payments) {
      if (failed >= LIMIT_PER_GROUP) break;
      if (payment.status !== 'Failed') continue;
      failed += 1;
      alerts.push({
        id: `payment-failed:${payment.id}`,
        title: 'Payment failed at the provider',
        detail: `${payment.bookingId} · ${payment.method} · ${ugx(payment.amount)}${
          payment.providerReference ? ` · ${payment.providerReference}` : ''
        }`,
        tone: 'danger',
        page: 'payments',
      });
    }
  }

  // Warning: work waiting on the desk.
  let handovers = 0;
  for (const handover of pendingHandovers) {
    if (handovers >= LIMIT_PER_GROUP) break;
    handovers += 1;
    alerts.push({
      id: `handover:${handover.id}`,
      title: 'Cash handover awaiting approval',
      detail: `${handover.cleaner} · ${ugx(handover.amount)} · handed over ${formatDate(handover.recordedOn)}`,
      tone: 'warning',
      page: 'cash',
    });
  }

  if (settings.notifyUnassigned) {
    let unassigned = 0;
    for (const booking of bookings) {
      if (unassigned >= LIMIT_PER_GROUP) break;
      if ((booking.status !== 'Pending' && booking.status !== 'Confirmed') || booking.cleanerId) continue;
      if (booking.dateISO < today) continue;
      unassigned += 1;
      alerts.push({
        id: `unassigned:${booking.id}`,
        title: 'Job still has no crew',
        detail: `${booking.id} · ${booking.service} · ${booking.area} · ${formatDate(booking.dateISO)}, ${booking.time}`,
        tone: 'warning',
        page: 'bookings',
      });
    }
  }

  return alerts.slice(0, TOTAL_LIMIT);
}
