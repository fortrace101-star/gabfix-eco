// Payment gateway adapter.
//
// The API talks to one interface; 'fake' is the local simulator and 'pesapal' is the
// real provider. Adding another means adding a module here and registering it below:
// the routes, settlement function and webhook verifier stay unchanged.
//
// Anything a provider needs in production is expressed on the interface:
//   - createIntent: start an authorisation and return the reference the provider
//     will quote in its callback plus what the app should show the customer.
//   - verifyEvent: turn a raw callback into a typed, signed event, or null when the
//     signature is missing or wrong.
//   - fetchStatus (optional): ask the provider where one payment stands. Providers
//     whose notifications are unsigned or carry no status (Pesapal) rely on this.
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
};

import { createDpoGateway, loadDpoConfig } from './dpo.ts';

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

// ---- Pesapal API 3.0 ----------------------------------------------------------------
const PESAPAL_URLS = {
  sandbox: 'https://cybqa.pesapal.com/pesapalv3',
  live: 'https://pay.pesapal.com/v3',
} as const;
type PesapalEnv = keyof typeof PESAPAL_URLS;

/** Where the adapter remembers IPN ids. index.ts supplies it so this file imports no Supabase code. */
export type IpnStore = {
  get(environment: string, url: string): Promise<string | null>;
  put(environment: string, url: string, ipnId: string): Promise<void>;
};
let ipnStore: IpnStore | null = null;
export const configurePaymentGateway = (deps: { ipnStore: IpnStore }): void => {
  ipnStore = deps.ipnStore;
};

/** Pesapal sends an `error` object even on success (all fields null), so test its contents. */
function pesapalError(body: any): string | null {
  const e = body?.error;
  if (e && (e.code || e.message || e.type || e.error_type)) return JSON.stringify(e);
  if (body?.status && String(body.status) !== '200') return `status ${body.status}: ${body.message ?? ''}`;
  return null;
}

export function createPesapalGateway(config: {
  key: string;
  secret: string;
  /** Public base of this function, e.g. https://<ref>.supabase.co/functions/v1/api */
  publicApiUrl: string;
  forcedEnv?: PesapalEnv;
}): PaymentGateway {
  let env: PesapalEnv | null = config.forcedEnv ?? null;
  let token: { value: string; expires: number } | null = null;

  async function requestToken(target: PesapalEnv) {
    const response = await fetch(`${PESAPAL_URLS[target]}/api/Auth/RequestToken`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ consumer_key: config.key, consumer_secret: config.secret }),
    });
    const body = await response.json().catch(() => null);
    if (!body?.token || pesapalError(body)) return null;
    const expires = Date.parse(body.expiryDate); // UTC; a token lasts at most 5 minutes
    return { value: body.token as string, expires: Number.isNaN(expires) ? Date.now() + 4 * 60_000 : expires };
  }

  /** Finds out which environment the key belongs to once, then reuses it. */
  async function auth(): Promise<{ env: PesapalEnv; token: string }> {
    if (env && token && token.expires - 30_000 > Date.now()) return { env, token: token.value };
    for (const target of env ? [env] : (['sandbox', 'live'] as const)) {
      const fresh = await requestToken(target);
      if (fresh) {
        env = target;
        token = fresh;
        return { env: target, token: fresh.value };
      }
    }
    throw new Error('Pesapal rejected the consumer key and secret in both environments.');
  }

  /**
   * Calls an endpoint and insists on a clean answer.
   *
   * `strict: false` is for GetTransactionStatus, which reports an unpaid order as
   * HTTP 200 with status "500" and an error object (`payment_details_not_found`),
   * while still returning a usable `status_code`. Treating that as a request failure
   * would make every pending payment look like a gateway outage.
   */
  async function call<T>(path: string, init: RequestInit = {}, strict = true): Promise<T> {
    const session = await auth();
    const response = await fetch(`${PESAPAL_URLS[session.env]}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${session.token}`,
      },
    });
    const body = await response.json().catch(() => null);
    if (strict) {
      const problem = response.ok ? pesapalError(body) : `HTTP ${response.status}`;
      if (problem) throw new Error(`Pesapal ${path} failed: ${problem}`);
    } else if (!response.ok) {
      throw new Error(`Pesapal ${path} failed: HTTP ${response.status}`);
    }
    return body as T;
  }

  /** The IPN id for the active environment, registered on first use. */
  async function ipnId(): Promise<string> {
    const { env: active } = await auth();
    const url = `${config.publicApiUrl}/payments/pesapal/ipn`;
    const known = await ipnStore?.get(active, url);
    if (known) return known;
    const created = await call<{ ipn_id: string }>('/api/URLSetup/RegisterIPN', {
      method: 'POST',
      body: JSON.stringify({ url, ipn_notification_type: 'POST' }),
    });
    await ipnStore?.put(active, url, created.ipn_id);
    return created.ipn_id;
  }

  /** status_code: 0 INVALID, 1 COMPLETED, 2 FAILED, 3 REVERSED. INVALID is not final. */
  function toEvent(status: any, providerReference: string): GatewayEvent | null {
    switch (Number(status.status_code)) {
      case 1:
        if (status.currency && status.currency !== 'UGX') {
          throw new Error(`Pesapal collected ${status.currency}, expected UGX`);
        }
        return { providerReference, status: 'paid', amount: Math.round(Number(status.amount)) };
      case 2:
        return { providerReference, status: 'failed', amount: 0, reason: status.description || 'The provider declined the payment.' };
      case 3:
        return { providerReference, status: 'failed', amount: 0, reason: 'The payment was reversed.' };
      default:
        return null;
    }
  }

  return {
    name: 'pesapal',
    supports: (method) => APP_METHODS.includes(method),

    async createIntent(input) {
      if (!input.phone) throw new Error('A phone number is needed to pay with Pesapal.');
      const [firstName = '', ...rest] = (input.customerName ?? '').trim().split(/\s+/);
      const order = await call<{ order_tracking_id: string; redirect_url: string }>(
        '/api/Transactions/SubmitOrderRequest',
        {
          method: 'POST',
          body: JSON.stringify({
            id: input.intentId, // our merchant reference: unique, 36 characters, digits/letters/dashes
            currency: 'UGX',
            amount: input.amount,
            description: `Gabfix ${input.bookingReference} ${input.kind}`.slice(0, 100),
            callback_url: `${config.publicApiUrl}/payments/pesapal/return/${input.intentId}`,
            notification_id: await ipnId(),
            billing_address: {
              phone_number: input.phone,
              country_code: 'UG',
              first_name: firstName,
              last_name: rest.join(' '),
            },
          }),
        },
      );
      return {
        provider: 'pesapal',
        providerReference: order.order_tracking_id,
        status: 'pending',
        instructions: 'Complete the payment on the Pesapal page.',
        checkoutUrl: order.redirect_url,
      };
    },

    // Pesapal's IPN has no signature and no status, so /payments/webhook must never settle from it.
    verifyEvent: async () => null,

    async fetchStatus(providerReference) {
      const status = await call<any>(
        `/api/Transactions/GetTransactionStatus?orderTrackingId=${encodeURIComponent(providerReference)}`,
        {},
        false,
      );
      // The wrapper status is unreliable here, so the presence of status_code is what
      // says the order was found. Anything else really is a failed lookup.
      if (!Number.isFinite(Number(status?.status_code))) {
        throw new Error(
          `Pesapal GetTransactionStatus failed: ${pesapalError(status) ?? 'no status_code in response'}`,
        );
      }
      return toEvent(status, providerReference);
    },
  };
}

let pesapalGateway: PaymentGateway | null = null;
let dpoGateway: PaymentGateway | null = null;

/** The adapter the API uses, chosen by PAYMENT_PROVIDER. */
export function getPaymentGateway(): PaymentGateway {
  const provider = (Deno.env.get('PAYMENT_PROVIDER') ?? 'fake').toLowerCase();
  const webhookSecret = Deno.env.get('PAYMENT_WEBHOOK_SECRET') ?? FAKE_WEBHOOK_SECRET;
  switch (provider) {
    case 'fake':
      return createFakeGateway(webhookSecret);
    case 'pesapal': {
      const key = Deno.env.get('PESAPAL_CONSUMER_KEY');
      const secret = Deno.env.get('PESAPAL_CONSUMER_SECRET');
      if (!key || !secret) {
        throw new Error('PESAPAL_CONSUMER_KEY and PESAPAL_CONSUMER_SECRET are required when PAYMENT_PROVIDER=pesapal');
      }
      const forced = (Deno.env.get('PESAPAL_ENV') ?? '').toLowerCase();
      // One instance per function instance, so the token and detected environment are cached.
      return (pesapalGateway ??= createPesapalGateway({
        key,
        secret,
        publicApiUrl: (Deno.env.get('PESAPAL_PUBLIC_API_URL') ?? `${Deno.env.get('SUPABASE_URL')}/functions/v1/api`).replace(/\/$/, ''),
        forcedEnv: forced === 'sandbox' || forced === 'live' ? forced : undefined,
      }));
    }
    case 'dpo': {
      const publicApiUrl = (Deno.env.get('DPO_PUBLIC_API_URL') ?? `${Deno.env.get('SUPABASE_URL')}/functions/v1/api`).replace(/\/$/, '');
      const config = loadDpoConfig(publicApiUrl);
      // One instance per function instance, so the config is validated once.
      return (dpoGateway ??= createDpoGateway({ config }) as unknown as PaymentGateway);
    }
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
