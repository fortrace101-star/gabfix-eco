import { staffApiBase } from './staff-api';
import { supabase } from './supabase';

/**
 * Desk reschedule: `PATCH /bookings/:id/schedule` on the staff API. The
 * customer app sends `{ dateISO, startTime }`; the endpoint accepts the same
 * for admin and manager sessions and keeps the booking's duration, deposit and
 * crew.
 */
export async function rescheduleStaffBooking(
  bookingId: string,
  dateISO: string,
  startTime: string,
): Promise<void> {
  if (!dateISO || !startTime) throw new Error('Choose a new date and time.');
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sign in again to continue.');

  let response: Response;
  try {
    response = await fetch(`${staffApiBase}/bookings/${encodeURIComponent(bookingId)}/schedule`, {
      method: 'PATCH',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ dateISO, startTime }),
    });
  } catch {
    throw new Error('The server did not answer. Check your connection.');
  }

  const payload = (await response.json().catch(() => null)) as
    | { error?: { message?: string } }
    | null;
  if (!response.ok) {
    throw new Error(payload?.error?.message ?? `Request failed (${response.status}).`);
  }
}
