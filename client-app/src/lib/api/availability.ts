import { apiRequest } from '@/lib/api/client';
import { hasApiBaseUrl } from '@/lib/config';

export type Slot = {
  /** 24-hour start time, for example `"09:00"`. */
  time: string;
  available: boolean;
  /** Seats left; drives the "Few left" hint. */
  remaining?: number;
};

type AvailabilityResponse = { slots?: Slot[] };

export type AvailabilityQuery = {
  serviceSlug: string;
  dateISO: string;
  /** P18 “Book same cleaner”: only return slots this cleaner can work. */
  cleanerId?: string;
};

const firstHour = 0;
const lastHour = 23;

/**
 * Local slot grid used until the backend is reachable: every hour of the day,
 * 00:00 to 23:00, is bookable. Bookings are not tied to a technician's roster,
 * so no slot is shown as fully booked; dispatch assigns a crew afterwards.
 */
export const localSlots = (_dateISO: string): Slot[] =>
  Array.from({ length: lastHour - firstHour + 1 }, (_, index) => {
    const hour = firstHour + index;
    return {
      time: `${String(hour).padStart(2, '0')}:00`,
      available: true,
      remaining: 9,
    };
  });

/** `GET /availability?service=&date=` (Part 2, P10) with a local fallback. */
export async function getAvailability({
  serviceSlug,
  dateISO,
  cleanerId,
}: AvailabilityQuery): Promise<readonly Slot[]> {
  if (!hasApiBaseUrl) return localSlots(dateISO);

  const params = new URLSearchParams({ service: serviceSlug, date: dateISO });
  if (cleanerId) params.set('cleanerId', cleanerId);

  const data = await apiRequest<AvailabilityResponse>(`/availability?${params.toString()}`);
  return Array.isArray(data?.slots) ? data.slots : localSlots(dateISO);
}
