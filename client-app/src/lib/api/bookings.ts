import { newBookingReference } from '@/lib/booking-reference';
import { hasApiBaseUrl } from '@/lib/config';
import { price, type BookingDraft, type PriceBreakdown } from '@/lib/pricing';

import { ApiError, apiRequest } from './client';

export type UploadTarget = {
  /** BookingMedia.id from the draft. */
  clientId: string;
  /** Server id used when the upload completes. */
  mediaId: string;
  /** Pre-signed one-file URL; the URL itself is the credential. */
  uploadUrl: string;
  headers?: Record<string, string>;
  expiresAtISO: string;
};

export type BookingResult = {
  /** The human-readable reference the app shows, e.g. GBX-7K2M9Q4T1B. */
  bookingId: string;
  priceBreakdown: PriceBreakdown;
  /** Present when the backend accepted media metadata and issued targets. */
  uploads?: UploadTarget[];
  /** The server's booking row. */
  booking?: { id: string; reference: string; status?: string };
  /** Present when the backend created this as a quote request rather than a payable booking. */
  isQuoteRequest?: true;
};

export type ServerBookingAssignment = {
  technicianId: string;
  name: string;
  /** Public roster photo, when the desk uploaded one. */
  photoUrl?: string;
  role: string;
  status: string;
};

export type ServerBookingItem = {
  service_id?: string;
  quantity?: number;
  /** Size-based fixed pricing: the chosen item saved on the booking line. */
  option_id?: string | null;
  option_name?: string | null;
  price?: number;
  services?: { slug?: string | null; name?: string | null } | null;
};

export type ServerBookingAddress = {
  label?: string | null;
  line1?: string | null;
  line2?: string | null;
  area?: string | null;
};

export type ServerBooking = {
  id: string;
  reference: string;
  status: string;
  source?: string;
  scheduledStart?: string | null;
  scheduledEnd?: string | null;
  billedHours?: number | null;
  total?: number;
  techniciansNeeded?: number | null;
  cancelReason?: string | null;
  createdAt?: string;
  address?: ServerBookingAddress | null;
  items?: ServerBookingItem[];
  /** Settled payments recorded by the desk, the cleaner or this app. */
  paidTotal?: number;
  /** The part of `paidTotal` the cleaner collected in cash. */
  cashPaid?: number;
  cashPaidAt?: string | null;
  /** Checklist answers the desk marked as visible to customers, e.g. re-entry time. */
  checklist?: { label: string; value: string }[];
  assignments: ServerBookingAssignment[];
};

/**
 * The customer's bookings as the desk sees them: dispatch assignments and the money
 * already collected, so cash the cleaner records shows up on this device too.
 */
export async function fetchMyBookings(): Promise<ServerBooking[]> {
  if (!hasApiBaseUrl) return [];
  const { bookings } = await apiRequest<{ bookings: ServerBooking[] }>('/bookings');
  return bookings ?? [];
}

export type ServerReceiptLine = {
  label: string;
  /** Service the item belongs to; present on item-based lines. */
  serviceName?: string | null;
  quantity: number;
  unitPrice: number;
  amount: number;
};

export type ServerReceiptPayment = {
  amount: number;
  method: string;
  paidAt: string | null;
  kind: string | null;
};

/** The server's receipt model for one booking; the client renders it. */
export type ServerReceipt = {
  id: string;
  reference: string;
  status: string;
  issuedAt: string;
  serviceDate: string | null;
  serviceEnd: string | null;
  billedHours: number | null;
  customerName: string | null;
  address: string;
  lines: ServerReceiptLine[];
  subtotal: number;
  promoCode: string | null;
  promoDiscount: number;
  total: number;
  paid: number;
  balance: number;
  /** MoMo/card method when a gateway settled the payment, otherwise the ledger method. */
  paymentMethod: string | null;
  payments: ServerReceiptPayment[];
};

/** The desk's own numbers for a booking, so the receipt follows the ledger. */
export async function fetchBookingReceipt(reference: string): Promise<ServerReceipt | null> {
  if (!hasApiBaseUrl) return null;
  try {
    const { receipt } = await apiRequest<{ receipt: ServerReceipt }>(
      `/bookings/${encodeURIComponent(reference)}/receipt`,
    );
    return receipt ?? null;
  } catch {
    // Offline, or a booking this device cannot read: the local copy is the fallback.
    return null;
  }
}

export type RecordedBookingPayment = {
  id: string;
  amount: number;
  method: string;
  provider: string;
  paidAt: string;
  kind: 'deposit' | 'balance';
  paid: number;
  balance: number;
};

/** What the API returns while a gateway payment is open or after it settles. */
export type PaymentIntentState = {
  intent: {
    id: string;
    status: 'pending' | 'paid' | 'failed';
    provider: string;
    providerReference: string;
    amount: number;
    method: string;
    kind: 'deposit' | 'balance';
    failureReason: string | null;
    expiresAt: string;
    /** Hosted provider page to open; null for providers that settle in-app. */
    checkoutUrl?: string | null;
  };
  /** Provider-specific instructions shown to the customer. */
  instructions?: string | null;
  payment: RecordedBookingPayment | null;
  paid: number;
  balance: number;
};

/**
 * One idempotency key per booking + kind + amount, kept for the session so "Try
 * again" resumes the same payment attempt instead of opening a second charge.
 */
const openPaymentKeys = new Map<string, string>();

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Starts a deposit or balance payment intent. The same idempotency key is reused
 * while the attempt is open, so a retry resumes the first intent instead of opening
 * a second charge. A failed attempt gets a fresh key when the customer tries again.
 *
 * Returns null when the device is offline or the API is not configured.
 */
export async function startBookingPaymentIntent(
  reference: string,
  input: { amount: number; method: string; kind: 'deposit' | 'balance'; phone?: string },
): Promise<PaymentIntentState | null> {
  if (!hasApiBaseUrl) return null;

  const attempt = `${reference}:${input.kind}:${input.amount}:${input.method}:${input.phone ?? ''}`;
  const send = () => {
    const idempotencyKey = openPaymentKeys.get(attempt) ?? `payment-${attempt}-${Date.now()}`;
    openPaymentKeys.set(attempt, idempotencyKey);
    return apiRequest<PaymentIntentState>(
      `/bookings/${encodeURIComponent(reference)}/payments/intents`,
      { method: 'POST', idempotencyKey, body: input },
    );
  };
  try {
    const reused = openPaymentKeys.has(attempt);
    const state = await send();
    if (!reused || state.intent.status !== 'failed') return state;
    openPaymentKeys.delete(attempt);
    return await send();
  } catch {
    openPaymentKeys.delete(attempt);
    return null;
  }
}

/**
 * Polls one intent until it settles or the deadline passes. Hosted checkouts (Pesapal)
 * need longer than an in-app prompt, because the customer pays on another page.
 * Returns null on a network error so the caller keeps the last known state.
 */
export async function awaitBookingPaymentIntent(
  intentId: string,
  timeoutMs = 180_000,
): Promise<PaymentIntentState | null> {
  if (!hasApiBaseUrl) return null;
  const deadline = Date.now() + timeoutMs;
  let state: PaymentIntentState | null = null;
  while (Date.now() < deadline) {
    try {
      state = await apiRequest<PaymentIntentState>(
        `/payments/intents/${encodeURIComponent(intentId)}`,
      );
    } catch {
      await sleep(2_000);
      continue;
    }
    if (state.intent.status !== 'pending') return state;
    await sleep(2_000);
  }
  return state;
}

/**
 * Registers a deposit or balance payment so the desk ledger shows it. The request
 * creates a payment intent and waits for the gateway to settle it, so a pending or
 * failed authorisation is recorded as such rather than lost with the device.
 *
 * Returns null when the device is offline, the API is not configured, or the payment
 * did not settle; the caller decides whether to treat the payment as unsettled.
 */
export async function recordBookingPayment(
  reference: string,
  input: { amount: number; method: string; kind: 'deposit' | 'balance'; phone?: string },
): Promise<RecordedBookingPayment | null> {
  const started = await startBookingPaymentIntent(reference, input);
  if (!started) return null;

  const attempt = `${reference}:${input.kind}:${input.amount}:${input.method}:${input.phone ?? ''}`;
  let state = started;

  // Providers answer by callback, so the app asks until the prompt is settled.
  try {
    const deadline = Date.now() + 20_000;
    while (state.intent.status === 'pending' && Date.now() < deadline) {
      await sleep(1_200);
      state = await apiRequest<PaymentIntentState>(
        `/payments/intents/${encodeURIComponent(state.intent.id)}`,
      );
    }
  } catch {
    openPaymentKeys.delete(attempt);
    return null;
  }

  if (state.intent.status === 'paid' && state.payment) {
    openPaymentKeys.delete(attempt);
    return { ...state.payment, paid: state.paid, balance: state.balance };
  }

  // A declined attempt is finished; a still-pending one keeps its key for a retry.
  if (state.intent.status === 'failed') openPaymentKeys.delete(attempt);
  return null;
}

const localBookingId = (): string => newBookingReference();

/**
 * One idempotency key per booking attempt, kept until the attempt is answered. A
 * retry after a dropped connection then resumes the same booking instead of
 * creating a second one, while a new slot or address is a new attempt.
 *
 * F12 client-side safety is mirrored here: the app refuses to submit the same draft
 * fingerprint twice while the first attempt is still pending, and the server routing in
 * `payment/[id].tsx` returns a failed balance payment back to stage six of the same
 * booking instead of `/profile/payments`.
 */
let bookingAttempt: { signature: string; key: string } | null = null;

const attemptSignature = (draft: BookingDraft): string =>
  [
    draft.serviceSlug,
    draft.schedule?.dateISO ?? '',
    draft.schedule?.startTime ?? '',
    draft.location?.street ?? '',
  ].join('|');

const attemptKey = (draft: BookingDraft): string => {
  const signature = attemptSignature(draft);
  if (bookingAttempt?.signature !== signature) {
    bookingAttempt = { signature, key: `booking-${Date.now()}-${draft.serviceSlug}` };
  }
  return bookingAttempt.key;
};

/**
 * P16: `PATCH /bookings/{id}/schedule` – moves the booking on the server, where lead
 * time and crew availability are re-checked. Returns null when no API is configured.
 */
export async function rescheduleBookingOnServer(
  bookingId: string,
  when: { dateISO: string; startTime: string },
): Promise<{ scheduledStart: string; scheduledEnd: string } | null> {
  if (!hasApiBaseUrl) return null;
  const data = await apiRequest<{
    booking?: { scheduledStart?: string; scheduledEnd?: string };
  }>(`/bookings/${encodeURIComponent(bookingId)}/schedule`, {
    method: 'PATCH',
    body: when,
  });
  const start = data?.booking?.scheduledStart;
  if (!start) return null;
  return { scheduledStart: start, scheduledEnd: data?.booking?.scheduledEnd ?? '' };
}

export type CancellationResult = {
  refundAmount: number;
  lateFee: number;
  /** True when nothing was paid digitally, so the fee sits on the account. */
  lateFeeDue: boolean;
  alreadyCancelled: boolean;
};

/**
 * P16: `POST /bookings/{id}/cancel`. The server owns the 24-hour policy, records the
 * refund and tells the desk; returns null when no API is configured so the sheet keeps
 * its local record.
 */
export async function cancelBookingOnServer(
  bookingId: string,
  reason: string,
): Promise<CancellationResult | null> {
  if (!hasApiBaseUrl) return null;
  const data = await apiRequest<{
    refundAmount?: number;
    lateFee?: number;
    lateFeeDue?: boolean;
    alreadyCancelled?: boolean;
  }>(`/bookings/${encodeURIComponent(bookingId)}/cancel`, {
    method: 'POST',
    body: { reason },
  });
  return {
    refundAmount: Number(data?.refundAmount ?? 0),
    lateFee: Number(data?.lateFee ?? 0),
    lateFeeDue: !!data?.lateFeeDue,
    alreadyCancelled: !!data?.alreadyCancelled,
  };
}

/**
 * `POST /bookings` with a local fallback until the endpoint is available. The
 * request mirrors the draft so the backend can price the booking again and
 * return its own breakdown (P12 submit sequence, step 2).
 *
 * Fixed-price bookings are created as confirmed and routed to payment; hourly and
 * quote pricing modes arrive as quote requests (status `requested`), priced by the
 * desk and approved from the bookings queue before any money is collected.
 */
export async function createBooking(draft: BookingDraft, total: number): Promise<BookingResult> {
  if (!hasApiBaseUrl) {
    return { bookingId: localBookingId(), priceBreakdown: price(draft) };
  }

  const idempotencyKey = attemptKey(draft);
  const result = await apiRequest<BookingResult>('/bookings', {
    method: 'POST',
    idempotencyKey,
    body: {
      serviceSlug: draft.serviceSlug,
      // Size-based fixed pricing: the server reads every price from the database;
      // the app sends item ids and quantities only.
      items:
        draft.items && draft.items.length > 0
          ? [{ serviceId: draft.serviceSlug, quantity: 1, options: draft.items }]
          : undefined,
      details: draft.details,
      addOns: draft.addOns,
      schedule: draft.schedule,
      location: draft.location,
      payment: draft.payment,
      promoCode: draft.promoCode,
      referralCode: draft.referralCode,
      scope: draft.scope,
      // The definition the answers were entered against (P1 version negotiation).
      form: draft.scope?.formDefinitionId
        ? { definitionId: draft.scope.formDefinitionId, version: draft.scope.schemaVersion }
        : undefined,
      media: (draft.media?.items ?? []).map(
        ({ id, kind, mimeType, sizeBytes, width, height, durationSec }) => ({
          clientId: id,
          kind,
          mimeType,
          bytes: sizeBytes,
          width,
          height,
          durationMs: durationSec ? durationSec * 1000 : undefined,
        }),
      ),
      notes: draft.notes,
    },
  }).catch((error: unknown) => {
    // A rejected booking is finished; only a network or timeout failure keeps the
    // key so the retry cannot book the job twice.
    if (error instanceof ApiError && !error.isNetworkError) bookingAttempt = null;
    throw error;
  });

  // The booking exists now; the next create is a fresh attempt.
  bookingAttempt = null;

  const booking = result.booking;

  if (booking?.status === 'requested') {
    return {
      ...result,
      isQuoteRequest: true,
      bookingId: booking.reference ?? result.bookingId,
    };
  }

  return {
    ...result,
    bookingId: booking?.reference ?? result.bookingId,
  };
}
