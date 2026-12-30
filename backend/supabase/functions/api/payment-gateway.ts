// Payment gateway adapter.
//
// The API talks to one interface; 'fake' is the local simulator and 'pawapay' is the
// real provider. Adding another means adding a module here and registering it below:
// the routes, settlement function and webhook verifier stay unchanged.
//
// Anything a provider needs in production is expressed on the interface:
//   - createIntent: start an authorisation and return the reference the provider
//     will quote in its callback plus what the app should show the customer.
//   - verifyEvent: turn a raw callback into a typed, signed event, or null when the
//     signature is missing or wrong.
//   - fetchStatus (optional): ask the provider where one payment stands. Providers
//     whose notifications are unsigned or carry no status rely on this.
//
// Settlement is NOT the adapter's job. The adapter never writes money; the route
// hands a verified event to `payment_intent_settle()`, which checks the amount and
// is replay-safe.

export type GatewayStatus = 'pending' | 'paid' | 'failed';

export type CreateIntentInput = {
  intentId: string;
  bookingReference: string;
  amount: number;
  /** mtn_momo, airtel_money or visa_card. */
  method: string;
  kind: 'deposit' | 'balance';
  customerName?: string | null;
  phone?: string | null;
};

export type CreateIntentResult = {
  provider: string;
  providerReference: string;
  status: GatewayStatus;
  /** Shown to the customer while the prompt is open. */
  instructions: string;
  /** Hosted checkout page when the provider uses a redirect instead of a prompt. */
  checkoutUrl?: string;
  /** Why an attempt failed at once. */
  reason?: string;
};

import { createPawaPayGateway, pawaPayConfig } from './pawapay.ts';

export type GatewayEvent = {
  providerReference: string;
  status: 'paid' | 'failed';
  amount: number;
  paidAt?: string;
  reason?: string;
};

export type PaymentGateway = {
  name: string;
  supports(method: string): boolean;
  createIntent(input: CreateIntentInput): Promise<CreateIntentResult>;
  verifyEvent(rawBody: string, headers: Headers): Promise<GatewayEvent | null>;
  /** Asks the provider for one payment's current state. null means still open. */
  fetchStatus?(providerReference: string): Promise<GatewayEvent | null>;
};

const encoder = new TextEncoder();

const toHex = (bytes: ArrayBuffer): string =>
  Array.from(new Uint8Array(bytes))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');

/** Constant-time comparison so a wrong signature cannot be timed byte by byte. */
function sameDigest(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index += 1) {
    diff |= a.charCodeAt(index) ^ b.charCodeAt(index);
  }
  return diff === 0;
}

async function hmac(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(payload));
  return toHex(signature);
}

/**
 * Local signing key for the fake provider. It is a simulator, not money, so a fixed
 * development secret is safe and makes the callback reproducible in tests. A real
 * provider must set PAYMENT_WEBHOOK_SECRET; the adapter is never built without it.
 */
export const FAKE_WEBHOOK_SECRET = 'gabfix-fake-gateway-secret';

const SIGNATURE_HEADER = 'x-gabfix-signature';
const TIMESTAMP_HEADER = 'x-gabfix-timestamp';
/** A callback older than this is refused so a captured body cannot be replayed later. */
const MAX_SKEW_MS = 5 * 60 * 1000;

const APP_METHODS = ['mtn_momo', 'airtel_money', 'visa_card'];

/**
 * Fake provider. It authorises instantly unless FAKE_GATEWAY_AUTO_APPROVE is 'false'
 * (or '0'), in which case the intent stays pending until a signed webhook arrives —
 * which is how the pending and failed states are exercised locally.
 *
 * The reference is deterministic from the intent id, so a retried createIntent call
 * finds the same provider reference instead of opening a second charge.
 */
export function createFakeGateway(secret: string): PaymentGateway {
  const autoApprove = !['false', '0'].includes(
    (Deno.env.get('FAKE_GATEWAY_AUTO_APPROVE') ?? 'true').toLowerCase(),
  );

  return {
    name: 'fake',
    supports: (method) => APP_METHODS.includes(method),

    async createIntent(input) {
      const providerReference = `fake_${input.intentId.replace(/-/g, '')}`;
      return {
        provider: 'fake',
        providerReference,
        status: autoApprove ? 'paid' : 'pending',
        instructions:
          input.method === 'visa_card'
            ? `Confirm the card payment of UGX ${input.amount.toLocaleString('en-UG')} if your bank asks.`
            : `Approve the UGX ${input.amount.toLocaleString('en-UG')} prompt sent to your phone.`,
      };
    },

    async verifyEvent(rawBody, headers) {
      const signature = headers.get(SIGNATURE_HEADER)?.trim().toLowerCase() ?? '';
      if (!signature) return null;

      const timestamp = headers.get(TIMESTAMP_HEADER)?.trim() ?? '';
      if (timestamp) {
        const sentAt = Number(timestamp);
        if (!Number.isFinite(sentAt) || Math.abs(Date.now() - sentAt) > MAX_SKEW_MS) return null;
      }

      const expected = await hmac(secret, timestamp ? `${timestamp}.${rawBody}` : rawBody);
      if (!sameDigest(expected, signature)) return null;

      let body: unknown;
      try {
        body = JSON.parse(rawBody);
      } catch {
        return null;
      }
      if (!body || typeof body !== 'object') return null;

      const event = body as Record<string, unknown>;
      const status = event.status === 'paid' || event.status === 'failed' ? event.status : null;
      const providerReference =
        typeof event.providerReference === 'string' ? event.providerReference.trim() : '';
      const amount = Math.round(Number(event.amount));
      if (!status || !providerReference || !Number.isFinite(amount) || amount <= 0) return null;

      return {
        providerReference,
        status,
        amount,
        paidAt: typeof event.paidAt === 'string' ? event.paidAt : undefined,
        reason: typeof event.reason === 'string' ? event.reason : undefined,
      };
    },
  };
}

/** The adapter the API uses, chosen by PAYMENT_PROVIDER. */
export function getPaymentGateway(): PaymentGateway {
  const provider = (Deno.env.get('PAYMENT_PROVIDER') ?? 'fake').toLowerCase();
  switch (provider) {
    case 'fake':
      return createFakeGateway(Deno.env.get('PAYMENT_WEBHOOK_SECRET') ?? FAKE_WEBHOOK_SECRET);
    case 'pawapay':
      return createPawaPayGateway(pawaPayConfig());
    default:
      // This used to warn and use `fake`, which approves instantly. A typo in production
      // must not mark bookings paid without any money moving.
      throw new Error(`PAYMENT_PROVIDER=${provider} has no adapter`);
  }
}

/** Exposed so tests can sign a callback exactly as the adapter's provider would. */
export const signGatewayPayload = async (
  secret: string,
  rawBody: string,
  timestamp?: number,
): Promise<{ signature: string; timestamp: string }> => {
  const sentAt = timestamp ? String(timestamp) : '';
  return {
    signature: await hmac(secret, sentAt ? `${sentAt}.${rawBody}` : rawBody),
    timestamp: sentAt,
  };
};
