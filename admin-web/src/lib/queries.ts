import type {
  Booking,
  BookingInstallment,
  BookingMedia,
  BookingScopeFact,
  BookingStatus,
  CashCollection,
  Cleaner,
  Customer,
  OperationsSettings,
  Payment,
  PaymentState,
  PendingHandover,
  Promo,
  RateCard,
} from '../types';
import { initialRateCard, initialSettings } from '../data';
import type { Json } from './database.types';
import { formatUGPhone } from './phone';
import { supabase } from './supabase';

/**
 * Live reads for the console. Shapes match `src/types.ts`, so pages did not change
 * when the mock arrays were replaced. The rate card and operations settings are
 * single rows; the bundled values in `src/data.ts` remain the fallback when a
 * row has never been written.
 */

const TZ = 'Africa/Kampala';

const timeLabel = (iso: string): string =>
  new Intl.DateTimeFormat('en-UG', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: TZ,
  })
    .format(new Date(iso))
    .toLowerCase();

const dateLabel = (iso: string): string => iso.slice(0, 10);

const STATUS_MAP: Record<string, BookingStatus> = {
  requested: 'Pending',
  awaiting_confirmation: 'Pending',
  confirmed: 'Confirmed',
  scheduled: 'Confirmed',
  on_the_way: 'In progress',
  in_progress: 'In progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

const toneFor = (index: number): string =>
  ['#DDF1E5', '#FCEFC7', '#DDEDF7', '#F4E1DC', '#E8E1F5', '#E2EFE8'][index % 6];

const money = (value: number | string | null | undefined): number =>
  typeof value === 'string' ? Number(value) : (value ?? 0);

const methodLabel = (method: string | null, provider: string | null): Payment['method'] =>
  method === 'cash'
    ? 'Cash'
    : /airtel/i.test(provider ?? '')
      ? 'Airtel Money'
      : /visa|card/i.test(provider ?? '')
        ? 'Visa card'
        : 'MTN MoMo';

const statusLabel = (status: string): Payment['status'] =>
  status === 'paid'
    ? 'Received'
    : status === 'pending'
      ? 'Pending'
      : status === 'refunded'
        ? 'Refunded'
        : 'Failed';

/** Stored `kind` wins; rows written before the column existed fall back to amount vs total. */
const kindLabel = (
  status: string,
  kind: string | null,
  amount: number,
  total: number,
): Payment['kind'] =>
  status === 'refunded'
    ? 'Refund'
    : status === 'failed'
      ? 'Failed payment'
      : kind === 'balance'
        ? 'Balance'
        : kind === 'deposit'
          ? 'Deposit'
          : amount < total
            ? 'Deposit'
            : 'Balance';

export type ConsoleData = {
  bookings: Booking[];
  cleaners: Cleaner[];
  customers: Customer[];
  payments: Payment[];
  cash: CashCollection[];
  /** Technician handovers the desk still has to check; they do not reduce cash due. */
  pendingHandovers: PendingHandover[];
  /** Promo codes, including whether the app home carousel shows them. */
  promos: Promo[];
  /** Support/cash settings, falling back to the bundled defaults when unwritten. */
  settings: OperationsSettings;
  /** The desk's rate card, falling back to `client-app/src/config/pricing.ts`. */
  rateCard: RateCard;
};

/** Reference → booking UUID, so the desk can assign by the id shown in the UI. */
const bookingIds = new Map<string, string>();

export async function loadConsoleData(): Promise<ConsoleData> {
  const [bookingsRes, itemsRes, assignmentsRes, addressesRes, profilesRes, techRes, inspectionsRes, paymentsRes, handoversRes, disputesRes, snapshotsRes, mediaRes, intentsRes, promosRes, settingsRes, rateCardRes] =
    await Promise.all([
      supabase
        .from('bookings')
        .select(
          'id, reference, status, scheduled_start, scheduled_end, billed_hours, total_price, customer_id, address_id, technicians_needed, notes',
        )
        .order('scheduled_start', { ascending: false }),
      supabase.from('booking_items').select('booking_id, quantity, price, services(name)'),
      supabase.from('job_assignments').select('booking_id, technician_id, crew_role, status'),
      supabase.from('addresses').select('id, area, line1'),
      supabase.from('profiles').select('id, full_name, phone, role, status'),
      supabase
        .from('technician_profiles')
        .select('user_id, display_name, active, priority_rating, verified_at'),
      supabase
        .from('inspections')
        .select('booking_id, status, scheduled_at')
        .neq('status', 'withdrawn')
        .order('required_at', { ascending: false }),
      supabase.from('payments').select('id, booking_id, amount, method, status, provider, kind, paid_at, created_at'),
      supabase
        .from('cash_handovers')
        .select('id, technician_id, amount, note, confirmed_at, created_at')
        .order('created_at', { ascending: true }),
      supabase.from('cash_disputes').select('id, technician_id, status, technician_note'),
      // Everything the customer answered while booking, across all stages.
      supabase.from('booking_form_snapshots').select('booking_id, questions, answers'),
      // Photos and videos the customer sent; only the finished uploads are shown.
      supabase
        .from('booking_media')
        .select('id, booking_id, storage_path, kind, mime_type, bytes, duration_ms, status, created_at')
        .eq('status', 'uploaded')
        .order('created_at', { ascending: true }),
      // App payment attempts that have not reached the ledger: pending and declined.
      supabase
        .from('payment_intents')
        .select('id, booking_id, amount, method, kind, status, provider, provider_reference, failure_reason, created_at, settled_at')
        .in('status', ['pending', 'failed'])
        .order('created_at', { ascending: false }),
      supabase
        .from('promo_codes')
        .select('id, code, title, caption, kind, value, scope, service_category, service_slugs, max_redemptions, expires_at, active, show_on_dashboard, sort_order, promo_redemptions(count)')
        .order('sort_order', { ascending: true }),
      supabase
        .from('operations_settings')
        .select('support_phone, support_whatsapp, support_email, support_hours, cash_reminder_hours, auto_assign, notify_unassigned, notify_failed_payment')
        .maybeSingle(),
      supabase.from('rate_card').select('card').maybeSingle(),
    ]);

  const failure =
    bookingsRes.error ??
    itemsRes.error ??
    assignmentsRes.error ??
    addressesRes.error ??
    profilesRes.error ??
    techRes.error ??
    inspectionsRes.error ??
    paymentsRes.error ??
    handoversRes.error ??
    disputesRes.error ??
    snapshotsRes.error ??
    mediaRes.error ??
    intentsRes.error ??
    promosRes.error ??
    settingsRes.error ??
    rateCardRes.error;
  if (failure) throw new Error(failure.message);

  const bookings = bookingsRes.data ?? [];
  const items = itemsRes.data ?? [];
  const assignments = assignmentsRes.data ?? [];
  const addresses = addressesRes.data ?? [];
  const profiles = profilesRes.data ?? [];
  const technicians = techRes.data ?? [];
  const inspectionRows = inspectionsRes.data ?? [];
  const paymentRows = paymentsRes.data ?? [];
  const handovers = handoversRes.data ?? [];
  const disputes = disputesRes.data ?? [];
  const snapshots = snapshotsRes.data ?? [];
  const mediaRows = mediaRes.data ?? [];

  // Media lives in the private `booking-media` bucket, so the drawer needs a signed
  // link for each finished upload.
  const signedMediaByPath = new Map<string, string>();
  if (mediaRows.length) {
    const { data: signed } = await supabase.storage
      .from('booking-media')
      .createSignedUrls(mediaRows.map((row) => row.storage_path), 60 * 60);
    for (const entry of signed ?? []) {
      if (entry.path && entry.signedUrl) signedMediaByPath.set(entry.path, entry.signedUrl);
    }
  }
  const mediaByBooking = new Map<string, BookingMedia[]>();
  for (const row of mediaRows) {
    const list = mediaByBooking.get(row.booking_id) ?? [];
    list.push({
      id: row.id,
      kind: row.kind === 'video' ? 'video' : 'image',
      url: signedMediaByPath.get(row.storage_path),
      label: row.mime_type ?? undefined,
      durationSec: row.duration_ms ? Math.round(row.duration_ms / 1000) : undefined,
    });
    mediaByBooking.set(row.booking_id, list);
  }

  const profileById = new Map(profiles.map((row) => [row.id, row]));
  const areaById = new Map(addresses.map((row) => [row.id, row.area]));
  const addressLineById = new Map(addresses.map((row) => [row.id, row.line1]));
  const techNameById = new Map(technicians.map((row) => [row.user_id, row.display_name]));

  // One inspection per booking matters here (the latest one that is still active).
  const inspectionByBooking = new Map<string, { status: string; scheduledAt: string | null }>();
  for (const row of inspectionRows) {
    if (!inspectionByBooking.has(row.booking_id)) {
      inspectionByBooking.set(row.booking_id, {
        status: row.status,
        scheduledAt: row.scheduled_at,
      });
    }
  }
  const serviceByBooking = new Map<string, string>();
  const servicesByBooking = new Map<string, string[]>();
  for (const item of items) {
    const name = (item.services as { name?: string } | null)?.name;
    if (name && !serviceByBooking.has(item.booking_id)) {
      serviceByBooking.set(item.booking_id, name);
    }
    if (!name) continue;
    const list = servicesByBooking.get(item.booking_id) ?? [];
    const label = Number(item.quantity) > 1 ? `${name} × ${item.quantity}` : name;
    if (!list.includes(label)) list.push(label);
    servicesByBooking.set(item.booking_id, list);
  }

  // The form snapshot keeps the questions as they were asked, so the drawer can
  // show every stage of the booking with readable labels rather than ids.
  type SnapshotField = {
    id?: string;
    label?: string;
    type?: string;
    options?: { id?: string; label?: string }[];
  };
  type SnapshotSection = { title?: string; fields?: SnapshotField[] };
  type SnapshotQuestions = { sections?: SnapshotSection[] };

  const answerText = (field: SnapshotField, answer: unknown): string | null => {
    if (answer === null || answer === undefined || answer === '') return null;
    if (Array.isArray(answer)) {
      if (answer.length === 0) return null;
      const labels = answer.map((value) => {
        const option = (field.options ?? []).find((entry) => entry.id === value);
        return option?.label ?? String(value);
      });
      return labels.join(', ');
    }
    if (typeof answer === 'boolean') return answer ? 'Yes' : 'No';
    if (typeof answer === 'object') {
      const measured = answer as { value?: unknown; unit?: string };
      if (measured.value === undefined || measured.value === null || measured.value === '') return null;
      return `${measured.value}${measured.unit ? ` ${measured.unit}` : ''}`;
    }
    const option = (field.options ?? []).find((entry) => entry.id === answer);
    return option?.label ?? String(answer);
  };

  const formFactsByBooking = new Map<string, BookingScopeFact[]>();
  for (const snapshot of snapshots) {
    const questions = (snapshot.questions ?? {}) as SnapshotQuestions;
    const answers = (snapshot.answers ?? {}) as Record<string, unknown>;
    const facts: BookingScopeFact[] = [];
    for (const section of questions.sections ?? []) {
      for (const field of section.fields ?? []) {
        if (!field.id || field.type === 'media-slot') continue;
        const value = answerText(field, answers[field.id]);
        if (!value) continue;
        facts.push({
          label: section.title ? `${section.title} · ${field.label ?? field.id}` : (field.label ?? field.id),
          value,
        });
      }
    }
    if (facts.length > 0) formFactsByBooking.set(snapshot.booking_id, facts);
  }

  const installmentsByBooking = new Map<string, BookingInstallment[]>();
  const historyByBooking = new Map<string, BookingInstallment[]>();
  const totalPriceById = new Map(bookings.map((row) => [row.id, money(row.total_price)]));
  for (const row of paymentRows) {
    if (!row.booking_id) continue;
    const entry: BookingInstallment = {
      id: row.id,
      kind: kindLabel(row.status, row.kind, money(row.amount), totalPriceById.get(row.booking_id) ?? 0),
      amount: money(row.amount),
      method: methodLabel(row.method, row.provider),
      status: statusLabel(row.status),
      dateISO: dateLabel(row.paid_at ?? row.created_at),
    };
    const history = historyByBooking.get(row.booking_id) ?? [];
    history.push(entry);
    historyByBooking.set(row.booking_id, history);
    // Only money actually received counts as an installment.
    if (row.status !== 'paid') continue;
    const list = installmentsByBooking.get(row.booking_id) ?? [];
    list.push(entry);
    installmentsByBooking.set(row.booking_id, list);
  }
  for (const map of [installmentsByBooking, historyByBooking]) {
    for (const list of map.values()) list.sort((a, b) => a.dateISO.localeCompare(b.dateISO));
  }

  const paidByBooking = new Map<string, number>();
  const refundedByBooking = new Set<string>();
  const cashByTechnician = new Map<string, number>();
  const cashConfirmedByTechnician = new Map<string, string>();
  for (const payment of paymentRows) {
    // Laundry payments have no booking; they belong to the laundry ledger.
    if (!payment.booking_id) continue;
    if (payment.status === 'refunded') refundedByBooking.add(payment.booking_id);
    const amount = money(payment.amount);
    if (payment.status === 'paid') {
      paidByBooking.set(payment.booking_id, (paidByBooking.get(payment.booking_id) ?? 0) + amount);
    }
    if (payment.method === 'cash' && payment.status === 'paid') {
      // Cash is attributed to the technician who recorded it.
      const technicianId = assignments.find((row) => row.booking_id === payment.booking_id)?.technician_id;
      if (technicianId) {
        cashByTechnician.set(technicianId, (cashByTechnician.get(technicianId) ?? 0) + amount);
        const when = dateLabel(payment.paid_at ?? payment.created_at);
        const current = cashConfirmedByTechnician.get(technicianId);
        if (!current || when > current) cashConfirmedByTechnician.set(technicianId, when);
      }
    }
  }

  const handoverByTechnician = new Map<string, number>();
  const pendingAmountByTechnician = new Map<string, number>();
  const pendingCountByTechnician = new Map<string, number>();
  const pendingHandovers: PendingHandover[] = [];
  for (const handover of handovers) {
    const amount = money(handover.amount);
    if (handover.confirmed_at) {
      // Only money the desk has checked reduces what the technician still owes.
      handoverByTechnician.set(
        handover.technician_id,
        (handoverByTechnician.get(handover.technician_id) ?? 0) + amount,
      );
      continue;
    }
    pendingAmountByTechnician.set(
      handover.technician_id,
      (pendingAmountByTechnician.get(handover.technician_id) ?? 0) + amount,
    );
    pendingCountByTechnician.set(
      handover.technician_id,
      (pendingCountByTechnician.get(handover.technician_id) ?? 0) + 1,
    );
    pendingHandovers.push({
      id: handover.id,
      cleanerId: handover.technician_id,
      cleaner:
        techNameById.get(handover.technician_id) ??
        profileById.get(handover.technician_id)?.full_name ??
        'Technician',
      amount,
      note: handover.note ?? undefined,
      recordedOn: dateLabel(handover.created_at),
      recordedAtISO: handover.created_at,
    });
  }
  pendingHandovers.sort((a, b) => a.recordedAtISO.localeCompare(b.recordedAtISO));

  const openDisputeByTechnician = new Map<string, string>();
  for (const dispute of disputes) {
    if (dispute.status === 'open') {
      openDisputeByTechnician.set(
        dispute.technician_id,
        dispute.technician_note ?? 'Cash reported does not match the booking total.',
      );
    }
  }

  bookingIds.clear();
  const bookingRows: Booking[] = bookings.map((row) => {
    bookingIds.set(row.reference, row.id);
    const paid = paidByBooking.get(row.id) ?? 0;
    const total = money(row.total_price);
    let payment: PaymentState = 'Balance due';
    if (refundedByBooking.has(row.id)) payment = 'Refunded';
    else if (paid > 0 && paid >= total) payment = 'Paid';
    else if (paid > 0) payment = 'Deposit paid';

    const start = new Date(row.scheduled_start).getTime();
    const end = new Date(row.scheduled_end).getTime();
    const lead = assignments.find(
      (item) => item.booking_id === row.id && item.crew_role === 'lead' && item.status !== 'removed',
    );
    const customer = profileById.get(row.customer_id);

    return {
      id: row.reference,
      customerId: row.customer_id,
      customer: customer?.full_name ?? 'Customer',
      phone: customer?.phone ? formatUGPhone(customer.phone) : '',
      service: serviceByBooking.get(row.id) ?? 'Cleaning',
      area: (row.address_id ? areaById.get(row.address_id) : null) ?? 'Kampala',
      dateISO: dateLabel(row.scheduled_start),
      time: timeLabel(row.scheduled_start),
      hours: Number(row.billed_hours ?? Math.max(1, Math.round((end - start) / 3_600_000))),
      cleanerId: lead?.technician_id,
      techniciansNeeded: row.technicians_needed ?? 1,
      crew: assignments
        .filter((item) => item.booking_id === row.id && item.status !== 'removed')
        .sort((a, b) => (a.crew_role === 'lead' ? -1 : b.crew_role === 'lead' ? 1 : 0))
        .map((item) => ({
          id: item.technician_id,
          name: techNameById.get(item.technician_id) ?? profileById.get(item.technician_id)?.full_name ?? 'Technician',
          role: item.crew_role === 'lead' ? ('Lead' as const) : ('Support' as const),
        })),
      inspection: inspectionByBooking.get(row.id),
      media: mediaByBooking.get(row.id),
      status: STATUS_MAP[row.status] ?? 'Pending',
      payment,
      total,
      paid,
      installments: installmentsByBooking.get(row.id) ?? [],
      paymentHistory: historyByBooking.get(row.id) ?? [],
      scope: {
        summary: `${row.technicians_needed} technician${row.technicians_needed === 1 ? '' : 's'} needed`,
        facts: (() => {
          const facts: BookingScopeFact[] = [];
          const services = servicesByBooking.get(row.id) ?? [];
          if (services.length > 0) facts.push({ label: 'Services', value: services.join(', ') });
          const addressLine = row.address_id ? addressLineById.get(row.address_id) : null;
          if (addressLine) facts.push({ label: 'Address', value: addressLine });
          facts.push(...(formFactsByBooking.get(row.id) ?? []));
          if (row.notes) facts.push({ label: 'Notes', value: row.notes });
          return facts.length > 0 ? facts : undefined;
        })(),
      },
    };
  });

  const jobsByTechnician = new Map<string, number>();
  for (const assignment of assignments) {
    if (assignment.status === 'removed') continue;
    jobsByTechnician.set(
      assignment.technician_id,
      (jobsByTechnician.get(assignment.technician_id) ?? 0) + 1,
    );
  }

  const cleanerRows: Cleaner[] = technicians.map((tech, index) => {
    const profile = profileById.get(tech.user_id);
    const cashTotal = cashByTechnician.get(tech.user_id) ?? 0;
    const handedOver = handoverByTechnician.get(tech.user_id) ?? 0;
    return {
      id: tech.user_id,
      name: tech.display_name,
      initials: tech.display_name
        .split(/\s+/)
        .map((part) => part[0])
        .slice(0, 2)
        .join('')
        .toUpperCase(),
      phone: profile?.phone ? formatUGPhone(profile.phone) : '',
      area: 'Kampala',
      rating: Number((3.8 + tech.priority_rating * 0.2).toFixed(1)),
      jobs: jobsByTechnician.get(tech.user_id) ?? 0,
      verified: Boolean(tech.verified_at),
      available: tech.active,
      languages: 'English, Luganda',
      tone: toneFor(index),
      cashDue: Math.max(cashTotal - handedOver, 0),
      cashConfirmedOn: cashConfirmedByTechnician.get(tech.user_id),
      cashRemitted: cashTotal - handedOver <= 0,
      cashDispute: openDisputeByTechnician.get(tech.user_id),
      pendingHandoverAmount: pendingAmountByTechnician.get(tech.user_id) ?? 0,
      pendingHandoverCount: pendingCountByTechnician.get(tech.user_id) ?? 0,
    };
  });

  const bookingsByCustomer = new Map<string, Booking[]>();
  for (const booking of bookingRows) {
    const list = bookingsByCustomer.get(booking.customerId) ?? [];
    list.push(booking);
    bookingsByCustomer.set(booking.customerId, list);
  }

  const customerRows: Customer[] = profiles
    .filter((row) => row.role === 'customer')
    .map((row) => {
      const list = bookingsByCustomer.get(row.id) ?? [];
      const spend = list.reduce((sum, booking) => sum + booking.paid, 0);
      const last = list
        .map((booking) => booking.dateISO)
        .sort()
        .at(-1);
      const status: Customer['status'] = list.length === 0 ? 'New' : 'Active';
      return {
        id: row.id,
        name: row.full_name,
        phone: row.phone ? formatUGPhone(row.phone) : '',
        email: '',
        area: list[0]?.area ?? 'Kampala',
        segment: 'Residential' as const,
        bookings: list.length,
        spend,
        lastBooking: last ?? '—',
        status,
      };
    });

  // Newest first on the Payments page, so the rows the desk is working through today
  // are at the top. Sorted on the real timestamp: `dateISO` is only the day.
  const datedPayments: { at: string; payment: Payment }[] = [];
  for (const row of paymentRows) {
    const booking = bookings.find((item) => item.id === row.booking_id);
    datedPayments.push({
      at: row.paid_at ?? row.created_at,
      payment: {
        id: row.id,
        bookingId: booking?.reference ?? '—',
        customer: profileById.get(booking?.customer_id ?? '')?.full_name ?? 'Customer',
        kind: kindLabel(row.status, row.kind, money(row.amount), money(booking?.total_price ?? 0)),
        method: methodLabel(row.method, row.provider),
        amount: money(row.amount),
        status: statusLabel(row.status),
        dateISO: dateLabel(row.paid_at ?? row.created_at),
      },
    });
  }

  // A pending or declined gateway attempt has no ledger row yet, so the desk could not
  // see it at all. Surface the attempt with its provider reference; a settled one is
  // already in the list above as a payment.
  for (const row of intentsRes.data ?? []) {
    const booking = bookings.find((item) => item.id === row.booking_id);
    datedPayments.push({
      at: row.settled_at ?? row.created_at,
      payment: {
        id: row.id,
        bookingId: booking?.reference ?? '—',
        customer: profileById.get(booking?.customer_id ?? '')?.full_name ?? 'Customer',
        kind:
          row.status === 'failed' ? 'Failed payment' : row.kind === 'balance' ? 'Balance' : 'Deposit',
        method: methodLabel('app', row.method),
        amount: money(row.amount),
        status: row.status === 'failed' ? 'Failed' : 'Pending',
        dateISO: dateLabel(row.settled_at ?? row.created_at),
        providerReference: row.provider_reference,
      },
    });
  }

  const paymentList: Payment[] = datedPayments
    .sort((a, b) => b.at.localeCompare(a.at))
    .map((entry) => entry.payment);

  const cashRows: CashCollection[] = cleanerRows
    .filter((cleaner) => cleaner.cashDue > 0 || cleaner.cashConfirmedOn)
    .map((cleaner) => ({
      id: cleaner.id,
      cleanerId: cleaner.id,
      cleaner: cleaner.name,
      period: cleaner.cashConfirmedOn ? `Up to ${cleaner.cashConfirmedOn}` : 'This week',
      confirmedOn: cleaner.cashConfirmedOn ?? dateLabel(new Date().toISOString()),
      amountDue: cleaner.cashDue,
      remitted: cleaner.cashRemitted,
      dispute: cleaner.cashDispute,
      pendingAmount: cleaner.pendingHandoverAmount,
      pendingCount: cleaner.pendingHandoverCount,
    }));

  const promoRows: Promo[] = (promosRes.data ?? []).map((row) => {
    const redemptions = row.promo_redemptions as { count?: number }[] | null;
    return {
      id: row.id,
      code: row.code,
      title: row.title,
      caption: row.caption,
      kind: row.kind as Promo['kind'],
      value: money(row.value),
      uses: redemptions?.[0]?.count ?? 0,
      limit: row.max_redemptions ?? 0,
      expires: row.expires_at ? dateLabel(row.expires_at) : '',
      active: row.active,
      scope: (row.scope ?? 'all') as Promo['scope'],
      serviceCategory: row.service_category ?? '',
      serviceSlugs: row.service_slugs ?? [],
      showOnDashboard: row.show_on_dashboard,
    };
  });

  const settingsRow = settingsRes.data;
  const settings: OperationsSettings = settingsRow
    ? {
        supportPhone: settingsRow.support_phone,
        supportWhatsapp: settingsRow.support_whatsapp,
        supportEmail: settingsRow.support_email,
        supportHours: settingsRow.support_hours,
        cashReminderHours: settingsRow.cash_reminder_hours,
        autoAssign: settingsRow.auto_assign,
        notifyUnassigned: settingsRow.notify_unassigned,
        notifyFailedPayment: settingsRow.notify_failed_payment,
      }
    : initialSettings;

  return {
    bookings: bookingRows,
    cleaners: cleanerRows,
    customers: customerRows,
    payments: paymentList,
    cash: cashRows,
    pendingHandovers,
    promos: promoRows,
    settings,
    rateCard: parseRateCard(rateCardRes.data?.card) ?? initialRateCard,
  };
}

/** A stored card only wins when it still has the shape the pricing page edits. */
function parseRateCard(value: unknown): RateCard | null {
  const card = value as Partial<RateCard> | null;
  if (!card || typeof card !== 'object') return null;
  const tiers = card.hourlyRates;
  if (!Array.isArray(tiers) || tiers.length === 0) return null;
  const validTiers = tiers.every(
    (tier) => Number.isFinite(tier?.minHours) && Number.isFinite(tier?.rate),
  );
  if (
    !validTiers ||
    !Number.isFinite(card.materialsPerHour) ||
    !Number.isFinite(card.vatRate) ||
    !Number.isFinite(card.minimumHours) ||
    !Number.isFinite(card.maximumHours) ||
    !Number.isFinite(card.addOnMinutes) ||
    !card.frequencyDiscounts ||
    !card.addOns
  ) {
    return null;
  }
  return card as RateCard;
}

/** The owner's support/cash settings. One row, so an upsert is enough. */
export async function saveOperationsSettings(next: OperationsSettings): Promise<void> {
  const { error } = await supabase.from('operations_settings').upsert({
    id: true,
    support_phone: next.supportPhone,
    support_whatsapp: next.supportWhatsapp,
    support_email: next.supportEmail,
    support_hours: next.supportHours,
    cash_reminder_hours: next.cashReminderHours,
    auto_assign: next.autoAssign,
    notify_unassigned: next.notifyUnassigned,
    notify_failed_payment: next.notifyFailedPayment,
    updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(error.message);
}

/** The rate card the desk prices from. Stored as one JSON document. */
export async function saveRateCard(next: RateCard): Promise<void> {
  const { error } = await supabase.from('rate_card').upsert({
    id: true,
    card: next as unknown as NonNullable<Json>,
    updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(error.message);
}

/** Toggle whether a code is live at checkout. */
export async function setPromoActive(id: string, active: boolean): Promise<void> {
  const { error } = await supabase.from('promo_codes').update({ active }).eq('id', id);
  if (error) throw new Error(error.message);
}

/** Toggle the customer app home carousel for one code. */
export async function setPromoOnDashboard(id: string, show: boolean): Promise<void> {
  const { error } = await supabase.from('promo_codes').update({ show_on_dashboard: show }).eq('id', id);
  if (error) throw new Error(error.message);
}

export type NewPromoInput = {
  code: string;
  title: string;
  caption: string;
  kind: Promo['kind'];
  value: number;
  limit: number;
  expires: string;
  scope: Promo['scope'];
  serviceCategory: string;
  serviceSlugs: string[];
  showOnDashboard: boolean;
};

/** Create a promo code the app and desk both read. */
export async function createPromoCode(input: NewPromoInput): Promise<void> {
  const { error } = await supabase.from('promo_codes').insert({
    code: input.code,
    title: input.title,
    caption: input.caption,
    kind: input.kind,
    value: input.value,
    max_redemptions: input.limit > 0 ? input.limit : null,
    expires_at: input.expires ? new Date(`${input.expires}T23:59:59`).toISOString() : null,
    scope: input.scope,
    service_category: input.scope === 'category' ? input.serviceCategory : null,
    service_slugs: input.scope === 'services' ? input.serviceSlugs : [],
    show_on_dashboard: input.showOnDashboard,
    active: true,
  });
  if (error) throw new Error(error.message);
}

/** Desk assignment through the same RPC the technician app relies on. */
export async function assignTechnician(reference: string, technicianId: string): Promise<void> {
  const bookingId = bookingIds.get(reference);
  if (!bookingId) throw new Error('Reload the booking before assigning it.');

  const { data, error } = await supabase
    .from('job_assignments')
    .select('crew_role')
    .eq('booking_id', bookingId)
    .neq('status', 'removed')
    .limit(1);
  if (error) throw new Error(error.message);

  const crewRole = data?.[0]?.crew_role ?? 'lead';
  const { error: rpcError } = await supabase.rpc('assign_technician', {
    p_booking: bookingId,
    p_technician: technicianId,
    p_crew_role: crewRole,
  });
  if (rpcError) throw new Error(rpcError.message);
}

/** Replace the whole crew in one go: one lead, optional helpers, 30-minute turnaround enforced. */
export async function assignBookingTeam(
  reference: string,
  leadTechnicianId: string,
  helperTechnicianIds: string[],
): Promise<void> {
  const bookingId = bookingIds.get(reference);
  if (!bookingId) throw new Error('Reload the booking before assigning it.');

  const { error } = await supabase.rpc('assign_booking_team', {
    p_booking: bookingId,
    p_lead_technician: leadTechnicianId,
    p_helper_technicians: helperTechnicianIds,
  });
  if (error) throw new Error(error.message);
}

/**
 * Off duty is the roster flag `assign_technician` checks, so dispatch stops
 * offering new jobs while it is off — this is not just a console label.
 */
export async function setTechnicianActive(technicianId: string, active: boolean): Promise<void> {
  const { error } = await supabase.rpc('set_technician_active', {
    p_technician: technicianId,
    p_active: active,
  });
  if (error) throw new Error(error.message);
}

/** Stamps who checked the technician in; the audit trigger records the change. */
export async function verifyTechnician(technicianId: string): Promise<void> {
  const { error } = await supabase.rpc('verify_technician', { p_technician: technicianId });
  if (error) throw new Error(error.message);
}

/**
 * Approving settles a handover the technician already recorded. Until this runs the
 * row has no `confirmed_at`, so the console still counts that cash as due.
 */
export async function approveCashHandover(handoverId: string): Promise<void> {
  const { error } = await supabase.rpc('approve_cash_handover', { p_handover: handoverId });
  if (error) throw new Error(error.message);
}

/**
 * Confirming a handover is the desk half of `record_cash_handover`. The insert
 * policy only covers the technician's own row, so the desk goes through the
 * `confirm_cash_handover` RPC, which also stamps who confirmed it.
 */
export async function confirmCashHandover(technicianId: string, amount: number): Promise<void> {
  if (amount <= 0) return;
  const { error } = await supabase.rpc('confirm_cash_handover', {
    p_technician: technicianId,
    p_amount: amount,
  });
  if (error) throw new Error(error.message);
}
