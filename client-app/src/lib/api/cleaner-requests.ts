import { apiRequest } from '@/lib/api/client';
import { hasApiBaseUrl } from '@/lib/config';

/**
 * `POST /bookings/{id}/cleaner-request`. The desk decides, so the server only records
 * the request and notifies the desk. The request covers every visit of the plan.
 * Returns null when no API is configured; the sheet keeps its local record then.
 */
export async function requestCleanerChangeOnServer(
  bookingId: string,
  input: { cleanerId?: string; cleanerName?: string; note?: string },
): Promise<{ requestId?: string } | null> {
  if (!hasApiBaseUrl) return null;
  const data = await apiRequest<{ request?: { id?: string } }>(
    `/bookings/${encodeURIComponent(bookingId)}/cleaner-request`,
    { method: 'POST', body: input },
  );
  return { requestId: data?.request?.id };
}

/** `DELETE /bookings/{id}/cleaner-request` withdraws the open request. */
export async function withdrawCleanerRequestOnServer(bookingId: string): Promise<void> {
  if (!hasApiBaseUrl) return;
  await apiRequest(`/bookings/${encodeURIComponent(bookingId)}/cleaner-request`, {
    method: 'DELETE',
  });
}
