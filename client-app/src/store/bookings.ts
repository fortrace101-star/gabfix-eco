import { useSyncExternalStore } from 'react';

import { mock } from '@/config/mock';
import { readAccountCache, registerAccountCacheReset, writeAccountCache } from '@/lib/account-cache';
import { fetchMyBookings, type ServerBooking, type ServerBookingItem } from '@/lib/api/bookings';
import { newBookingReference } from '@/lib/booking-reference';
import { cancelAssignmentReminder } from '@/lib/local-notifications';
import { isRecurringFrequency, nextOccurrenceISO, toISODate } from '@/lib/plans';
import type {
  BookingDetails,
  BookingItemChoice,
  BookingLocation,
  BookingMediaItem,
  BookingPayment,
  BookingScope,
  ServicePricing,
} from '@/lib/pricing';
import { itemLines } from '@/lib/pricing';
import { addNotification } from '@/store/notifications';

const STORAGE_KEY = 'gabfix.bookings.v1';

export type BookingStatus = 'upcoming' | 'completed' | 'cancelled';

export type SavedBooking = {
  id: string;
  serviceSlug: string;
  serviceName: string;
  status: BookingStatus;
  createdAtISO: string;
  /** Date of the service (YYYY-MM-DD) when known. */
  dateISO?: string;
  /** Start time (HH:mm) when known. */
  startTime?: string;
  area?: string;
  street?: string;
  propertyType?: string;
  cleaners: number;
  hours: number;
  total: number;
  paid: number;
  balance: number;
  paymentPlan?: string;
  paymentMethod?: string;
  phone?: string;
  contactName?: string;
  /** Assigned cleaner, once assignment exists (P18 “Book same cleaner”). */
  cleanerId?: string;
  cleanerName?: string;
  /** All assigned technicians; lead first. */
  technicians?: {
    id: string;
    name: string;
    role: 'lead' | 'helper';
    status?: string;
    /** Roster photo from the desk, shown on the booking. */
    photoUrl?: string;
  }[];
  /** Mock assignment (S1 12.3): when the assignee should appear, and when they did. */
  assignAtISO?: string;
  assignedAtISO?: string;
  /** When the customer last opened this booking, so a newer stage change can beacon. */
  updatesSeenAtISO?: string;
  /** Pending local notification for the assignment, so it can be cancelled. */
  assignmentNotificationId?: string;
  /** The server's booking status, so tracking follows the cleaner's steps. */
  serverStatus?: 'confirmed' | 'scheduled' | 'on_the_way' | 'in_progress' | 'completed' | 'cancelled';
  /** S1 12.4: set when the job reaches the completed state. */
  completedAtISO?: string;
  /** The customer skipped the rating prompt; do not ask again. */
  ratingSkippedAtISO?: string;
  /** F6: this upcoming visit was booked by completing a recurring plan's previous visit. */
  seededFromId?: string;
  /** Checklist answers the desk marked as visible to customers. */
  checklist?: { label: string; value: string }[];
  /** Job scope facts captured at booking time (Phase 2). */
  scope?: BookingScope;
  /** Size-based fixed pricing: the chosen room/item names and quantities shown on job details. */
  itemLines?: { name: string; quantity: number }[];
  /** Local/finalized media attached to the job (Phase 2). */
  media?: BookingMediaItem[];
  /** P18: the choices needed to prefill a fresh draft from this booking. */
  rebook?: {
    /** D6 pricing type the booking was placed with, so a fixed price stays all-in on the receipt. */
    pricing?: ServicePricing;
    details: BookingDetails;
    addOns: string[];
    /** Size-based fixed pricing: the picked items the booking was made with. */
    items?: BookingItemChoice[];
    scope?: BookingScope;
    media?: BookingMediaItem[];
    location?: BookingLocation;
    payment?: BookingPayment;
    promoCode?: string;
  };
  /** Set when the customer moved the booking to a new date/time. */
  rescheduledAtISO?: string;
  /** P13: an authorisation attempt failed; an unpaid hold is released after 30 minutes. */
  paymentFailedAtISO?: string;
  /** H10: a quote-mode service was submitted for pricing; nothing has been charged. */
  quoteRequestedAtISO?: string;
  /** Why the customer cancelled, captured on P16. */
  cancelReason?: string;
  cancelledAtISO?: string;
  /** Deposit refunded on cancellation (UGX). */
  refundAmount?: number;
  /** Late fee charged when cancelling within 24 hours (UGX). */
  lateFee?: number;
  /** P27b: the balance was settled in-app (not cash at the door). */
  balancePayment?: {
    amount: number;
    method: string;
    atISO: string;
  };
  /** Cash the cleaner recorded in the ERP and the desk's ledger accepted. */
  cashPayment?: {
    amount: number;
    atISO: string;
  };
  /** A deposit paid in-app before the visit (30% of a confirmed quote). */
  depositPayment?: {
    amount: number;
    method: string;
    atISO: string;
  };
  /** P27b: a cash late fee on the account was cleared with a digital method. */
  lateFeeSettledAtISO?: string;
  lateFeePaidMethod?: string;
  /** P27f: a digital tip sent after a completed clean. */
  tip?: {
    amount: number;
    method: string;
    atISO: string;
  };
};

type BookingsState = {
  bookings: SavedBooking[];
  hydrated: boolean;
};

let state: BookingsState = { bookings: [], hydrated: false };
const listeners = new Set<() => void>();

const getState = () => state;

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const persist = (bookings: SavedBooking[]) => {
  void writeAccountCache(STORAGE_KEY, bookings);
};

const setBookings = (bookings: SavedBooking[]) => {
  state = { ...state, bookings };
  listeners.forEach((listener) => listener());
  persist(bookings);
};

/** Called once at boot and when the active account changes. */
export async function hydrateBookings(): Promise<void> {
  let bookings: SavedBooking[] = [];
  try {
    const parsed = await readAccountCache<unknown>(STORAGE_KEY);
    if (Array.isArray(parsed)) {
      bookings = parsed.filter((item): item is SavedBooking => Boolean(item && (item as SavedBooking).id));
    }
  } catch {
    bookings = [];
  }

  // Bookings saved before beacons existed start caught up; only what changes from
  // now on should raise one.
  let baselined = false;
  bookings = bookings.map((booking) => {
    if (booking.updatesSeenAtISO) return booking;
    baselined = true;
    return {
      ...booking,
      updatesSeenAtISO: bookingUpdateAtISO(booking) ?? new Date().toISOString(),
    };
  });

  state = { bookings, hydrated: true };
  listeners.forEach((listener) => listener());
  if (baselined) persist(bookings);
  expireUnpaidBookings();
}

const resetBookings = () => {
  state = { bookings: [], hydrated: false };
  listeners.forEach((listener) => listener());
};

registerAccountCacheReset(resetBookings);

export function addBooking(booking: SavedBooking): void {
  if (state.bookings.some((item) => item.id === booking.id)) return;
  const assignAtISO =
    booking.assignAtISO ??
    (mock.assignment.enabled
      ? new Date(Date.parse(booking.createdAtISO) + mock.assignment.delayMs).toISOString()
      : undefined);
  setBookings([{ ...booking, assignAtISO }, ...state.bookings]);
}

export function getBookings(): SavedBooking[] {
  return state.bookings;
}

export function getBookingById(id: string): SavedBooking | undefined {
  return state.bookings.find((item) => item.id === id);
}

/** The chosen items for a booking, from the saved names or the frozen draft snapshot. */
export function savedItemLines(booking: SavedBooking): { name: string; quantity: number }[] {
  if (booking.itemLines && booking.itemLines.length > 0) return booking.itemLines;
  if (booking.rebook) {
    return itemLines(booking.rebook).map((line) => ({ name: line.name, quantity: line.quantity }));
  }
  return [];
}

/** Booking lines the server saved with an item option name (size-based fixed pricing). */
const serverItemLines = (items?: ServerBookingItem[]): { name: string; quantity: number }[] =>
  (items ?? [])
    .map((line) => {
      const name = line.option_name?.trim();
      const quantity = Number(line.quantity) || 0;
      return name && quantity > 0 ? { name, quantity } : null;
    })
    .filter((line): line is { name: string; quantity: number } => line !== null);

export function updateBooking(id: string, patch: Partial<Omit<SavedBooking, 'id'>>): void {
  if (!state.bookings.some((item) => item.id === id)) return;
  setBookings(state.bookings.map((item) => (item.id === id ? { ...item, ...patch } : item)));
}

/** P16 reschedule. The deposit stays; only the date/time move. */
export function rescheduleBooking(
  id: string,
  schedule: { dateISO: string; startTime: string },
): void {
  const booking = state.bookings.find((item) => item.id === id);
  void cancelAssignmentReminder(booking?.assignmentNotificationId);
  updateBooking(id, {
    ...schedule,
    rescheduledAtISO: new Date().toISOString(),
    assignmentNotificationId: undefined,
  });
}

const recurringBookingId = (): string => {
  for (let step = 0; step < 100; step += 1) {
    const id = newBookingReference();
    if (!state.bookings.some((item) => item.id === id)) return id;
  }
  return newBookingReference();
};

/**
 * F6: a completed recurring job books the next visit for the same person and plan, so Home's
 * next clean, the bookings list and the plan's next-visit date stay current without a server.
 * Idempotent: a date that is already booked is never seeded twice.
 */
function seedNextRecurringVisit(booking: SavedBooking, now: number): void {
  if (!mock.completion.enabled || !mock.completion.seedNextVisit) return;
  const frequency = booking.rebook?.details.frequency;
  if (!isRecurringFrequency(frequency) || !booking.dateISO) return;

  const todayISO = toISODate(new Date(now));
  let dateISO = booking.dateISO;
  for (let guard = 0; dateISO <= todayISO && guard < 500; guard += 1) {
    dateISO = nextOccurrenceISO(dateISO, frequency);
  }
  if (dateISO <= todayISO) return;

  const alreadyBooked = state.bookings.some(
    (item) =>
      item.status !== 'cancelled' &&
      item.serviceSlug === booking.serviceSlug &&
      item.dateISO === dateISO,
  );
  if (alreadyBooked) return;

  addBooking({
    id: recurringBookingId(),
    serviceSlug: booking.serviceSlug,
    serviceName: booking.serviceName,
    status: 'upcoming',
    createdAtISO: new Date(now).toISOString(),
    dateISO,
    startTime: booking.startTime,
    area: booking.area,
    street: booking.street,
    propertyType: booking.propertyType,
    cleaners: booking.cleaners,
    hours: booking.hours,
    total: booking.total,
    paid: 0,
    balance: booking.total,
    paymentPlan: booking.paymentPlan,
    paymentMethod: booking.paymentMethod,
    phone: booking.phone,
    contactName: booking.contactName,
    // A recurring plan keeps the same person (P17), so the visit starts assigned.
    cleanerId: booking.cleanerId,
    cleanerName: booking.cleanerName,
    assignedAtISO: booking.cleanerId ? new Date(now).toISOString() : undefined,
    scope: booking.scope,
    rebook: booking.rebook,
    seededFromId: booking.id,
  });
}

/** S1 12.4: mock completion. Notifies once and unlocks the optional rating. */
export function completeBooking(id: string, now: number = Date.now()): void {
  const booking = state.bookings.find((item) => item.id === id);
  if (!booking || booking.status !== 'upcoming') return;

  updateBooking(id, { status: 'completed', completedAtISO: new Date(now).toISOString() });
  seedNextRecurringVisit(booking, now);
  addNotification({
    id: `booking-review-${id}`,
    kind: 'booking',
    title: 'How did it go?',
    body: `${booking.serviceName} is complete. Rate the job and ${booking.cleanerName ?? 'your cleaner'} — both optional.`,
    createdAtISO: new Date().toISOString(),
    href: `/booking/${id}/rate`,
  });
}

/** The customer chose "Skip for now", so the rating prompt is not shown again. */
export function skipBookingRating(id: string): void {
  updateBooking(id, { ratingSkippedAtISO: new Date().toISOString() });
}

/**
 * Server statuses that are a real booking in this app. `requested` and
 * `awaiting_confirmation` are quote requests, which live in Bookings → Requests.
 */
const localStatusForServerStatus = (
  status: string,
): { status: BookingStatus; serverStatus?: SavedBooking['serverStatus'] } | null => {
  switch (status) {
    case 'confirmed':
      return { status: 'upcoming', serverStatus: 'confirmed' };
    case 'scheduled':
      return { status: 'upcoming', serverStatus: 'scheduled' };
    case 'on_the_way':
      return { status: 'upcoming', serverStatus: 'on_the_way' };
    case 'in_progress':
      return { status: 'upcoming', serverStatus: 'in_progress' };
    case 'completed':
      return { status: 'completed', serverStatus: 'completed' };
    case 'cancelled':
      return { status: 'cancelled', serverStatus: 'cancelled' };
    default:
      return null;
  }
};

const localSchedule = (
  iso: string | null | undefined,
): { dateISO?: string; startTime?: string } => {
  if (!iso) return {};
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return {};
  return {
    dateISO: toISODate(date),
    startTime: `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`,
  };
};

/**
 * A booking the desk (or another device) established, as a record this device can
 * render. Without this, a booking made or paid outside the app never reached the
 * Upcoming list, because the list only ever read this device's storage.
 */
function bookingFromServer(item: ServerBooking): SavedBooking | null {
  const mapped = localStatusForServerStatus(item.status);
  if (!mapped) return null;

  const firstItem = item.items?.[0];
  const total = item.total ?? 0;
  const paid = Math.min(item.paidTotal ?? 0, total || item.paidTotal || 0);
  const start = item.scheduledStart ? Date.parse(item.scheduledStart) : NaN;
  const end = item.scheduledEnd ? Date.parse(item.scheduledEnd) : NaN;
  const derivedHours =
    Number.isFinite(start) && Number.isFinite(end) && end > start
      ? Math.round((end - start) / 3_600_000)
      : 1;
  const technicians = (item.assignments ?? [])
    .filter((assignment) => assignment.status !== 'removed')
    .map((assignment) => ({
      id: assignment.technicianId,
      name: assignment.name,
      photoUrl: assignment.photoUrl,
      role: (assignment.role === 'lead' ? 'lead' : 'helper') as 'lead' | 'helper',
      status: assignment.status,
    }))
    .sort((a, b) => (a.role === 'lead' ? -1 : b.role === 'lead' ? 1 : 0));
  const lead = technicians.find((technician) => technician.role === 'lead') ?? technicians[0];
  const address = item.address ?? undefined;
  const atISO = new Date().toISOString();

  return {
    id: item.reference || item.id,
    serviceSlug: firstItem?.services?.slug ?? 'custom',
    serviceName: firstItem?.services?.name ?? firstItem?.services?.slug ?? 'Service',
    status: mapped.status,
    serverStatus: mapped.serverStatus,
    cancelReason: item.cancelReason ?? undefined,
    cancelledAtISO: mapped.status === 'cancelled' ? atISO : undefined,
    createdAtISO: item.createdAt ?? atISO,
    ...localSchedule(item.scheduledStart),
    area: address?.area ?? undefined,
    street: address?.line1 ?? undefined,
    cleaners: item.techniciansNeeded ?? 1,
    hours: item.billedHours ?? derivedHours,
    total,
    paid,
    balance: Math.max(total - paid, 0),
    technicians: technicians.length > 0 ? technicians : undefined,
    cleanerId: lead?.id,
    cleanerName: lead?.name,
    checklist: item.checklist && item.checklist.length > 0 ? item.checklist : undefined,
    itemLines: (() => {
      const lines = serverItemLines(item.items);
      return lines.length > 0 ? lines : undefined;
    })(),
    assignedAtISO: lead ? atISO : undefined,
    // An imported booking starts caught up; only later stage changes beacon.
    updatesSeenAtISO: atISO,
  };
}

/**
 * Pulls dispatch's assignment and the job's server state for every booking saved
 * on this device, so the customer sees both even when they changed elsewhere.
 * Bookings the device does not know yet are imported, so a job established or paid
 * at the desk (or on another handset) still shows in Upcoming.
 */
export async function syncBookingsFromServer(): Promise<void> {
  try {
    const server = await fetchMyBookings();
    if (server.length === 0) return;
    let changed = false;
    let hasMatch = false;
    const next = state.bookings.map((booking) => {
      const match = server.find(
        (item) => item.reference === booking.id || item.id === booking.id,
      );
      if (!match) return booking;
      hasMatch = true;
      const technicians = (match.assignments ?? [])
        .filter((assignment) => assignment.status !== 'removed')
        .map((assignment) => ({
          id: assignment.technicianId,
          name: assignment.name,
          photoUrl: assignment.photoUrl,
          role: (assignment.role === 'lead' ? 'lead' : 'helper') as 'lead' | 'helper',
          status: assignment.status,
        }))
        .sort((a, b) => (a.role === 'lead' ? -1 : b.role === 'lead' ? 1 : 0));
      const lead = technicians.find((assignment) => assignment.role === 'lead') ?? technicians[0];
      // Bookings created before the app used the reference still carry the desk
      // UUID; switch them to the reference every screen shows.
      let updated = match.reference !== booking.id ? { ...booking, id: match.reference } : booking;

      const serverStatus = match.status as SavedBooking['serverStatus'];
      if (serverStatus && updated.serverStatus !== serverStatus) {
        updated = { ...updated, serverStatus };
      }

      // The desk or another device can change the time, place, or service details.
      // Refresh them so the Upcoming list shows the current booking.
      const schedule = localSchedule(match.scheduledStart);
      if (schedule.dateISO && schedule.dateISO !== updated.dateISO) {
        updated = { ...updated, dateISO: schedule.dateISO, rescheduledAtISO: new Date().toISOString() };
      }
      if (schedule.startTime && schedule.startTime !== updated.startTime) {
        updated = { ...updated, startTime: schedule.startTime };
      }
      const area = match.address?.area ?? undefined;
      const street = match.address?.line1 ?? undefined;
      if (area !== undefined && area !== updated.area) {
        updated = { ...updated, area };
      }
      if (street !== undefined && street !== updated.street) {
        updated = { ...updated, street };
      }
      const firstItem = match.items?.[0];
      const serviceName = firstItem?.services?.name ?? firstItem?.services?.slug;
      const serviceSlug = firstItem?.services?.slug;
      if (serviceName && serviceName !== updated.serviceName) {
        updated = { ...updated, serviceName };
      }
      if (serviceSlug && serviceSlug !== updated.serviceSlug) {
        updated = { ...updated, serviceSlug };
      }
      if (typeof match.total === 'number' && match.total !== updated.total) {
        const nextPaid = Math.max(updated.paid, match.paidTotal ?? 0);
        updated = {
          ...updated,
          total: match.total,
          paid: nextPaid,
          balance: Math.max(match.total - nextPaid, 0),
        };
      }
      if (typeof match.techniciansNeeded === 'number' && match.techniciansNeeded !== updated.cleaners) {
        updated = { ...updated, cleaners: match.techniciansNeeded };
      }
      if (typeof match.billedHours === 'number' && match.billedHours !== updated.hours) {
        updated = { ...updated, hours: match.billedHours };
      }
      const checklist = match.checklist && match.checklist.length > 0 ? match.checklist : undefined;
      if (JSON.stringify(checklist) !== JSON.stringify(updated.checklist)) {
        updated = { ...updated, checklist };
      }
      const lines = serverItemLines(match.items);
      if (lines.length > 0 && JSON.stringify(lines) !== JSON.stringify(updated.itemLines)) {
        updated = { ...updated, itemLines: lines };
      }

      // A cancellation made on another device or by the desk moves the booking to
      // the Cancelled tab and clears its reminder.
      if (match.status === 'cancelled' && updated.status !== 'cancelled') {
        updated = {
          ...updated,
          status: 'cancelled',
          cancelledAtISO: updated.cancelledAtISO ?? new Date().toISOString(),
          cancelReason: updated.cancelReason ?? match.cancelReason ?? undefined,
        };
        void cancelAssignmentReminder(updated.assignmentNotificationId);
      } else if (match.cancelReason && match.cancelReason !== updated.cancelReason) {
        updated = { ...updated, cancelReason: match.cancelReason };
      }

      const techniciansChanged = JSON.stringify(updated.technicians ?? []) !== JSON.stringify(technicians);
      if (techniciansChanged) {
        updated = {
          ...updated,
          technicians,
          cleanerId: lead?.id,
          cleanerName: lead?.name,
          assignedAtISO: lead ? new Date().toISOString() : updated.assignedAtISO,
        };
      } else if (lead && (booking.cleanerId !== lead.id || booking.cleanerName !== lead.name)) {
        updated = {
          ...updated,
          cleanerId: lead.id,
          cleanerName: lead.name,
          assignedAtISO: new Date().toISOString(),
        };
      }

      // The cleaner's "Record cash" writes a cash payment on the server; the customer's
      // paid total and balance follow it so the wallet shows the cash as received.
      const paidTotal = match.paidTotal ?? 0;
      const cashPaid = match.cashPaid ?? 0;
      if (paidTotal > updated.paid) {
        updated = {
          ...updated,
          paid: paidTotal,
          balance: Math.max(updated.total - paidTotal, 0),
        };
      }
      if (cashPaid > 0 && cashPaid !== (booking.cashPayment?.amount ?? 0)) {
        updated = {
          ...updated,
          cashPayment: {
            amount: cashPaid,
            atISO: match.cashPaidAt ?? new Date().toISOString(),
          },
        };
      }

      if (updated !== booking) changed = true;
      return updated;
    });

    const imported = server
      .filter(
        (item) =>
          !state.bookings.some(
            (booking) => booking.id === item.reference || booking.id === item.id,
          ),
      )
      .map((item) => bookingFromServer(item))
      .filter((booking): booking is SavedBooking => booking !== null);

    // Always publish the pulled state so the Upcoming list re-renders with the
    // server's current values, even when only a non-tracked field moved.
    if (imported.length > 0) setBookings([...imported, ...next]);
    else if (hasMatch || changed) setBookings(next);

    // The cleaner presses "Complete job" in the ERP, which writes the booking's
    // status on the server. Mirror it through the normal completion path so the
    // visit leaves Upcoming for Completed and the rating prompt appears.
    server
      .filter((item) => item.status === 'completed')
      .forEach((item) => {
        const local = state.bookings.find(
          (booking) => booking.id === item.reference || booking.id === item.id,
        );
        if (local?.status === 'upcoming') completeBooking(local.id);
      });
  } catch (error) {
    // Offline or no API: keep whatever assignment and status are already saved.
    console.warn('syncBookingsFromServer failed', error);
  }
}

/** A part-payment (deposit) against a confirmed booking. */
export function payBookingDeposit(id: string, amount: number, method: string): void {
  const booking = state.bookings.find((item) => item.id === id);
  if (!booking || booking.balance <= 0) return;
  const applied = Math.min(Math.max(amount, 0), booking.balance);
  if (applied <= 0) return;
  updateBooking(id, {
    paid: booking.paid + applied,
    balance: booking.balance - applied,
    paymentPlan: booking.paymentPlan ?? 'deposit',
    depositPayment: { amount: applied, method, atISO: new Date().toISOString() },
  });
}

/** P27b: pays the remaining balance of one booking from the wallet screen. */
export function payBookingBalance(id: string, method: string): void {
  const booking = state.bookings.find((item) => item.id === id);
  if (!booking || booking.balance <= 0) return;
  updateBooking(id, {
    paid: booking.paid + booking.balance,
    balance: 0,
    balancePayment: {
      amount: booking.balance,
      method,
      atISO: new Date().toISOString(),
    },
  });
}

/** P27f: records a digital tip against the completed booking. */
export function addBookingTip(id: string, amount: number, method: string): void {
  if (amount <= 0) return;
  updateBooking(id, {
    tip: { amount, method, atISO: new Date().toISOString() },
  });
}

/** P27b: clears late fees charged to the account (cancelled cash bookings). */
export function settleLateFees(ids: string[], method: string): void {
  if (ids.length === 0) return;
  const atISO = new Date().toISOString();
  setBookings(
    state.bookings.map((item) =>
      ids.includes(item.id)
        ? { ...item, lateFeeSettledAtISO: atISO, lateFeePaidMethod: method }
        : item,
    ),
  );
}

/** P13: records a failed authorisation so an unpaid booking can be released. */
export function markPaymentFailed(id: string): void {
  updateBooking(id, { paymentFailedAtISO: new Date().toISOString() });
}

/** How long an unpaid booking is held after a failed authorisation (Open item 25). */
export const PAYMENT_HOLD_MS = 30 * 60_000;

/**
 * P13 auto-cancel: an unpaid booking whose authorisation failed more than 30 minutes
 * ago is released, matching the provider callback rule. Called at boot and whenever
 * the bookings list is opened, so a hold cannot outlive the window.
 */
export function expireUnpaidBookings(now: number = Date.now()): number {
  const expired = state.bookings.filter(
    (booking) =>
      booking.status === 'upcoming' &&
      booking.paid === 0 &&
      booking.paymentFailedAtISO !== undefined &&
      now - Date.parse(booking.paymentFailedAtISO) >= PAYMENT_HOLD_MS,
  );
  if (expired.length === 0) return 0;

  const atISO = new Date(now).toISOString();
  setBookings(
    state.bookings.map((booking) =>
      expired.some((item) => item.id === booking.id)
        ? {
            ...booking,
            status: 'cancelled',
            cancelledAtISO: atISO,
            cancelReason: 'Payment not completed',
            refundAmount: 0,
            lateFee: 0,
          }
        : booking,
    ),
  );
  return expired.length;
}

/** P16 cancel. Records the reason and the local refund/late-fee outcome. */
export function cancelBooking(
  id: string,
  details: { reason: string; refundAmount: number; lateFee: number },
): void {
  const booking = state.bookings.find((item) => item.id === id);
  void cancelAssignmentReminder(booking?.assignmentNotificationId);
  updateBooking(id, {
    status: 'cancelled',
    cancelledAtISO: new Date().toISOString(),
    cancelReason: details.reason,
    refundAmount: details.refundAmount,
    lateFee: details.lateFee,
    assignmentNotificationId: undefined,
  });
}

/**
 * Booking stages the customer did not cause: an assignee, completion, cancellation or
 * cash recorded on the job. Used for the Bookings tab badge and each card's beacon.
 */
const bookingUpdateAtISO = (booking: SavedBooking): string | undefined => {
  const stamps = [
    booking.createdAtISO,
    booking.assignedAtISO,
    booking.completedAtISO,
    booking.cancelledAtISO,
    booking.cashPayment?.atISO,
    booking.rescheduledAtISO,
  ].filter((value): value is string => typeof value === 'string');

  return stamps.reduce<string | undefined>(
    (latest, value) => (!latest || Date.parse(value) > Date.parse(latest) ? value : latest),
    undefined,
  );
};

export function hasBookingUpdate(booking: SavedBooking): boolean {
  const updatedAt = bookingUpdateAtISO(booking);
  if (!updatedAt) return false;
  const seenAt = booking.updatesSeenAtISO ?? booking.createdAtISO;
  return Date.parse(updatedAt) > Date.parse(seenAt);
}

/** Opening the details is what clears a booking's beacon. */
export function markBookingSeen(id: string): void {
  const booking = state.bookings.find((item) => item.id === id);
  if (!booking || !hasBookingUpdate(booking)) return;
  updateBooking(id, { updatesSeenAtISO: new Date().toISOString() });
}

export function useBookings(): SavedBooking[] {
  return useSyncExternalStore(subscribe, getState, getState).bookings;
}

export function useBookingUpdateCount(): number {
  return useSyncExternalStore(
    subscribe,
    () => getState().bookings.filter(hasBookingUpdate).length,
    () => getState().bookings.filter(hasBookingUpdate).length,
  );
}

export function useBookingsHydrated(): boolean {
  return useSyncExternalStore(subscribe, getState, getState).hydrated;
}
