import { hasApiBaseUrl } from '@/lib/config';
import { fetchBookingReceipt, type ServerReceipt } from './bookings';

/**
 * Receipts. The backend already exposes the receipt for a booking
 * (`GET /bookings/:id/receipt`). This module is the client's first-class home for it so
 * the wallet and the receipt screen read server receipts as the source of truth when the
 * API is configured, with the local copy as the offline fallback.
 */

/** Fetch the server receipt for a booking, by booking reference. */
export async function fetchReceipt(reference: string): Promise<ServerReceipt | null> {
  if (!hasApiBaseUrl) return null;
  return fetchBookingReceipt(reference);
}

/**
 * A server receipt, re-typed for the client so the wallet and the receipt screen read a
 * single shape. Today this is the same shape as `ServerReceipt`; kept explicit so the wallet
 * can swap to a richer receipt model later without touching every consumer.
 */
export type ReceiptViewModel = ServerReceipt;

/**
 * Try to read a server receipt for a booking reference. Returns the server receipt when
 * available, otherwise `null` so the caller falls back to the local copy.
 */
export async function receiptForBooking(
  reference: string,
): Promise<ReceiptViewModel | null> {
  return fetchReceipt(reference);
}
