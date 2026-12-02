import { hasApiBaseUrl } from '@/lib/config';
import { apiRequest } from './client';
import {
  type PaymentIntentState,
  type RecordedBookingPayment,
  recordBookingPayment,
} from './bookings';

/**
 * Payment intents. The desk creates an intent for a deposit or balance payment; the
 * provider settles it by callback, and this module polls until the prompt is settled.
 *
 * This module is a thin client surface over the intent lifecycle the backend already
 * exposes (`POST /bookings/:id/payments/intents`, `GET /payments/intents/:id`,
 * `POST /payments/webhook`). The raw helper `recordBookingPayment` lives in `bookings.ts`;
 * this module gives the wallet and the payment screen a cleaner API to call.
 */
export type CreatePaymentIntentInput = {
  amount: number;
  method: string;
  kind: 'deposit' | 'balance';
};

/**
 * Register a deposit or balance payment intent for a booking and wait for the provider
 * to settle it. Returns the recorded payment when it settles, or `null` when the API is
 * not configured, the device is offline, or the payment did not settle in time.
 *
 * When the API is configured the booking reference is used as the booking id, because the
 * backend routes payment intents by booking reference.
 */
export async function createPaymentIntent(
  reference: string,
  input: CreatePaymentIntentInput,
): Promise<RecordedBookingPayment | null> {
  if (!hasApiBaseUrl) return null;
  return recordBookingPayment(reference, input);
}

/** Read a single open or settled payment intent. Returns the intent state. */
export async function getPaymentIntent(
  intentId: string,
): Promise<PaymentIntentState | null> {
  if (!hasApiBaseUrl) return null;
  try {
    const state = await apiRequest<PaymentIntentState>(
      `/payments/intents/${encodeURIComponent(intentId)}`,
    );
    return state;
  } catch {
    return null;
  }
}

/** The result of asking the server for a booking's payment state. */
export type PaymentState = {
  /** The booking reference, for display. */
  reference: string;
  /** Total price the desk charged. */
  total: number;
  /** Already collected (deposits + balance + cash the cleaner logged). */
  paid: number;
  /** Amount still owed. */
  balance: number;
  /** Last recorded payment, if any. */
  lastPayment: RecordedBookingPayment | null;
};
