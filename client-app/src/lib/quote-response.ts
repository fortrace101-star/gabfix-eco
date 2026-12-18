import { Alert } from 'react-native';

import { respondToQuote, type ServerQuoteRequest } from '@/lib/api/quotes';
import { addBooking, getBookings } from '@/store/bookings';
import { syncQuoteRequests } from '@/store/quotes';

const toDateISO = (iso: string | null): string | undefined => {
  if (!iso) return undefined;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return undefined;
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const toTime = (iso: string | null): string | undefined => {
  if (!iso) return undefined;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return undefined;
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
};

/**
 * The customer accepts or declines a priced quote. Accepting confirms the booking;
 * the local booking list gets the new record so it shows in Upcoming.
 */
export async function respondToServerQuote(
  quote: ServerQuoteRequest,
  action: 'accept' | 'decline',
): Promise<boolean> {
  try {
    const result = await respondToQuote(quote.quoteId, action);
    if (action === 'accept') {
      const booking = result.booking;
      const total =
        typeof booking.total_price === 'number'
          ? booking.total_price
          : Number(booking.total_price ?? quote.amount ?? 0);
      const firstItem = booking.booking_items?.[0]?.services ?? null;
      const address = booking.addresses;
      const reference = booking.reference || quote.reference;
      const crew = result.quote.crew ?? [];
      const lead = crew.find((member) => member.role === 'lead') ?? crew[0];
      const alreadyLocal = getBookings().some(
        (item) => item.id === reference || item.id === booking.id,
      );
      if (!alreadyLocal) {
        addBooking({
          id: reference,
          serviceSlug: firstItem?.slug ?? 'custom',
          serviceName: firstItem?.name ?? quote.serviceName,
          status: 'upcoming',
          createdAtISO: new Date().toISOString(),
          dateISO: toDateISO(booking.scheduled_start ?? quote.scheduledStartISO),
          startTime: toTime(booking.scheduled_start ?? quote.scheduledStartISO),
          area: address?.area ?? undefined,
          street: address?.line1 ?? undefined,
          cleaners: 1,
          hours: 0,
          total,
          paid: 0,
          balance: total,
          cleanerId: lead?.id,
          cleanerName: lead?.name,
          assignedAtISO: lead ? new Date().toISOString() : undefined,
        });
      }
    }
    await syncQuoteRequests();
    if (action === 'accept') {
      Alert.alert('Quote accepted', 'Your booking is confirmed. You can find it in Upcoming.');
    }
    return true;
  } catch (error) {
    Alert.alert(
      'Could not update the quote',
      error instanceof Error ? error.message : 'Try again in a moment.',
    );
    return false;
  }
}
