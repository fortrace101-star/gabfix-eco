import { supabase } from './supabase';

/**
 * Manager decisions (E3): cancellation requests raised by customer relations or
 * sales. They go through a security-definer RPC so the booking status history
 * keeps the trail — a direct `bookings` update would skip it.
 *
 * Bookings no longer wait for manual confirmation: fixed-price bookings confirm
 * at once, and quote bookings confirm when the customer accepts a sent price.
 */

export type CancellationRequest = {
  id: string;
  bookingId: string;
  reason: string;
  createdAt: string;
  requestedBy: string | null;
  bookingReference: string;
  bookingStatus: string;
  scheduledStart: string;
  total: number;
  customerName: string;
  phone: string;
  area: string;
  serviceName: string;
};

export type ApprovalsQueue = {
  cancellations: CancellationRequest[];
  requesterNames: Record<string, string>;
};

type BookingShape = {
  id: string;
  reference: string;
  status: string;
  source?: string;
  scheduled_start: string;
  total_price: number | string | null;
  created_at?: string;
  customer_name: string | null;
  customer_phone: string | null;
  notes?: string | null;
  addresses: { area: string | null } | null;
  booking_items: { quantity: number; services: { name: string } | null }[];
};

const money = (value: number | string | null): number =>
  value === null ? 0 : typeof value === 'string' ? Number(value) : value;

const firstService = (booking: BookingShape): string =>
  booking.booking_items.find((line) => line.services?.name)?.services?.name ?? 'Service';

const fail = (message: string): never => {
  throw new Error(message);
};

export async function loadApprovalsQueue(): Promise<ApprovalsQueue> {
  const [requestsRes, profilesRes] = await Promise.all([
    supabase
      .from('cancellation_requests')
      .select(
        'id, booking_id, reason, created_at, requested_by, bookings!inner(id, reference, status, scheduled_start, total_price, customer_name, customer_phone, addresses(area), booking_items(quantity, services(name)))',
      )
      .eq('status', 'pending')
      .order('created_at', { ascending: true }),
    supabase.from('profiles').select('id, full_name'),
  ]);

  const failure = requestsRes.error ?? profilesRes.error;
  if (failure) throw new Error(failure.message);

  const requesterNames: Record<string, string> = {};
  for (const profile of profilesRes.data ?? []) {
    requesterNames[profile.id] = profile.full_name;
  }

  const cancellations: CancellationRequest[] = (requestsRes.data ?? []).map((row) => {
    const booking = row.bookings as unknown as BookingShape;
    return {
      id: row.id,
      bookingId: row.booking_id,
      reason: row.reason,
      createdAt: row.created_at,
      requestedBy: row.requested_by,
      bookingReference: booking.reference,
      bookingStatus: booking.status,
      scheduledStart: booking.scheduled_start,
      total: money(booking.total_price),
      customerName: booking.customer_name ?? 'Customer',
      phone: booking.customer_phone ?? '',
      area: booking.addresses?.area ?? 'Kampala',
      serviceName: firstService(booking),
    };
  });

  return { cancellations, requesterNames };
}

export async function cancelStaffBooking(
  bookingId: string,
  reason: string,
  note: string,
): Promise<void> {
  if (!reason.trim()) fail('A cancellation reason is required.');
  // The bookings list carries the customer-facing reference; the RPC wants the row id.
  let id = bookingId;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(bookingId)) {
    const { data, error } = await supabase
      .from('bookings')
      .select('id')
      .eq('reference', bookingId)
      .maybeSingle();
    if (error) fail(error.message);
    const found = data as { id?: string } | null;
    if (!found?.id) {
      fail('That booking was not found.');
      return;
    }
    id = found.id;
  }
  const { error } = await supabase.rpc('cancel_booking', {
    p_booking: id,
    p_reason: reason.trim(),
    p_note: note.trim() || undefined,
  });
  if (error) fail(error.message);
}

export async function decideCancellation(
  requestId: string,
  approve: boolean,
  note: string,
): Promise<void> {
  const { error } = await supabase.rpc('decide_cancellation_request', {
    p_request: requestId,
    p_approve: approve,
    p_note: note.trim() || undefined,
  });
  if (error) fail(error.message);
}
