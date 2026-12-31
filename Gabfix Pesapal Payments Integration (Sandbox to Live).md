# Gabfix: Pesapal Payments Integration (Sandbox to Live)

Pesapal plugs into the payment layer Gabfix already has: one new adapter, one migration, four small API routes and a rework of the payment screen. After that, swapping the consumer key and secret is all it takes to go from sandbox to live.

## 1. Where Pesapal goes in your repo

I read the `gabfix-eco-main` zip. It already contains a provider-neutral payment layer from the G1 work: a gateway adapter, a `payment_intents` table, a settlement function and a webhook route. Only a `fake` provider exists. Your checklist lists the real adapter as open item **G1-V2** and the provider choice as decision **D12**. Pesapal fills that gap, so **do not** build the separate `payments` table and standalone edge functions from the earlier draft of this document; they would duplicate what is here.

| Piece | File | Today | Change for Pesapal |
| --- | --- | --- | --- |
| Gateway interface and fake provider | `backend/supabase/functions/api/payment-gateway.ts` | `PaymentGateway` has `createIntent` and `verifyEvent`. `getPaymentGateway()` picks an adapter from `PAYMENT_PROVIDER`; only `fake` exists | Add a Pesapal adapter, an optional `fetchStatus` method and a `pesapal` case (section 6) |
| Start a payment | `backend/supabase/functions/api/index.ts`, `POST /bookings/:id/payments/intents` | Inserts a `payment_intents` row, calls the adapter, settles at once if it says paid. The adapter's `checkoutUrl` is dropped | Store and return `checkoutUrl` (section 7) |
| Poll a payment | same file, `GET /payments/intents/:id` | Expires stale intents, returns state | While pending, ask Pesapal for the real status (section 7) |
| Provider callback | same file, `POST /payments/webhook` | Checks an HMAC signature. Pesapal's IPN is unsigned and expects a different reply | Leave it alone. Add `GET` and `POST /payments/pesapal/ipn` (section 7) |
| Settlement | `migrations/20261128150000_payment_intents.sql`: `payment_intent_settle()`, `payment_intent_fail()` | Writes the `payments` row once, refuses a wrong amount, replay-safe | No change. Pesapal reuses it |
| Schema | `payment_intents` | One row per attempt, unique on `(provider, provider_reference)` | New migration: `checkout_url` column and a `payment_gateway_ipn` table (section 5) |
| Client API | `client-app/src/lib/api/bookings.ts`, `recordBookingPayment` | Creates an intent, polls for 20 seconds | Open `checkoutUrl` in a browser, poll longer (section 8) |
| Client screen | `client-app/src/app/payment/[id].tsx` | Simulates the provider prompt with timers, then records the payment | Start the real intent first, drop the simulation for gateway payments (section 8) |
| Desk | `admin-web/src/App.tsx` (`retryPayment`, `reconcilePayment`), `pages/Payments.tsx` | Buttons only change local screen state | Call a new reconcile route (section 9) |
| Tests | `backend/tests/api-contract.test.mjs` | 15 tests against the fake provider | Keep `fake` as the default; add adapter tests (section 10) |

The screens that start a payment need no change of their own: `book/[slug]/review.tsx` (new booking), `booking/[id].tsx` (deposit and balance), `profile/payments.tsx` and `booking/[id]/rate.tsx` (tips) all route to `/payment/[id]`.

## 2. How sandbox and live switch

Pesapal's two environments have different base URLs and different credentials, and an IPN id registered in one does not exist in the other.

|  | Sandbox | Live |
| --- | --- | --- |
| Base URL | `https://cybqa.pesapal.com/pesapalv3` | `https://pay.pesapal.com/v3` |
| Credentials | Pesapal demo keys | Your merchant consumer key and secret |
| IPN id | Sandbox-only | Live-only |

The adapter removes every manual step:

1. **Environment auto-detection.** On first use it tries the key and secret against sandbox, then live. Whichever accepts them becomes the active environment for that function instance. Set `PESAPAL_ENV=sandbox` or `live` to skip detection.
2. **IPN auto-registration.** The adapter looks the IPN id up in `payment_gateway_ipn` by environment and URL, and registers it with Pesapal when missing. You never copy an id by hand.
3. **Nothing else is environment-specific.** URLs, currency (`UGX`) and field names are the same in both.

`PAYMENT_PROVIDER=pesapal` is a one-time switch away from `fake`. After that, replacing `PESAPAL_CONSUMER_KEY` and `PESAPAL_CONSUMER_SECRET` is the only change between sandbox and live. One detail: on a cold start with live keys and no `PESAPAL_ENV`, the adapter sends them to the sandbox host once before falling back to live. That is Pesapal's own host, but set `PESAPAL_ENV=live` in production if you would rather it never happen.

## 3. The flow end to end

1. The customer picks a method on one of the screens above and lands on `/payment/[id]`.
2. The payment screen calls `POST /bookings/:id/payments/intents` straight away, with an `Idempotency-Key`.
3. The API inserts a `payment_intents` row (`provider = 'pesapal'`) and calls the adapter's `createIntent`. The adapter gets a token, makes sure the IPN is registered, and sends `SubmitOrderRequest` with `id` set to the intent id.
4. Pesapal returns an `order_tracking_id` and a `redirect_url`. The API saves them as `provider_reference` and `checkout_url` and returns the intent to the app.
5. The app opens `checkout_url` in an in-app browser. The customer chooses card or mobile money on Pesapal's page and pays.
6. Pesapal does two things independently: it redirects the browser to our `callback_url`, which bounces back into the app (`gabfix://payment/return`), and it calls our IPN route.
7. The IPN route and the polling route both ask Pesapal `GetTransactionStatus` for the real result. Neither trusts the notification itself, because Pesapal says the callback and IPN carry no payment status.
8. A completed payment goes through the existing `payment_intent_settle()`, which writes the `payments` row once. A failed one goes through `payment_intent_fail()`.
9. The app polls `GET /payments/intents/:id` until the intent is `paid` or `failed`, then shows the existing success or failure screens.

## 4. Configuration

| Name | Value | Notes |
| --- | --- | --- |
| `PAYMENT_PROVIDER` | `pesapal` | Leave unset (or `fake`) for local tests |
| `PESAPAL_CONSUMER_KEY` | demo key, later live key | The only values that change at go-live |
| `PESAPAL_CONSUMER_SECRET` | demo secret, later live secret | Never commit it |
| `PESAPAL_ENV` | `sandbox` or `live` (optional) | Skips detection |
| `PESAPAL_PUBLIC_API_URL` | optional | Public base URL of the `api` function. Defaults to `$SUPABASE_URL/functions/v1/api`. Needed locally (a tunnel URL), because Pesapal cannot reach `127.0.0.1` |
| `APP_PAYMENT_RETURN_URL` | optional, default `gabfix://payment/return` | Where the return page sends the customer back into the app |

Hosted project:

```bash
supabase secrets set PAYMENT_PROVIDER=pesapal PESAPAL_CONSUMER_KEY="<key>" PESAPAL_CONSUMER_SECRET="<secret>"
supabase functions deploy api
```

Local: put the same names in `backend/supabase/.env.local` and run `npx supabase functions serve api --env-file supabase/.env.local`. `backend/supabase/.gitignore` already ignores `.env.local` and `.temp`.

`PAYMENT_WEBHOOK_SECRET` is not used for Pesapal: its IPN is unsigned, so authenticity comes from re-querying Pesapal instead.

Two repo hygiene points I noticed while in the zip. The root `.gitignore` lists only `Legacy-ERP.zip` and `pesapal-recovery-codes.txt`, so add `.env*`, `supabase/.temp/` and `*.zip`. And a file named `S` at the repo root is a Netscape cookie file (a `curl` cookie jar); delete it and keep it out of git. The two JWTs in `api-contract.test.mjs` are Supabase's public local-demo keys, so those are harmless.

## 5. Database migration

New file `backend/supabase/migrations/20261203120000_pesapal_gateway.sql` (the latest existing one is `20261129140000`):

```sql
-- Where the customer is sent to pay, for providers with a hosted page.
alter table public.payment_intents
  add column if not exists checkout_url text;

-- IPN ids are per provider, environment and URL, so sandbox and live never mix.
create table if not exists public.payment_gateway_ipn (
  provider text not null,
  environment text not null,
  url text not null,
  ipn_id text not null,
  created_at timestamptz not null default now(),
  primary key (provider, environment, url)
);

-- RLS on with no policies: only the service role (the api function) can read or write.
alter table public.payment_gateway_ipn enable row level security;
```

After applying it, regenerate `admin-web/src/lib/database.types.ts` and `erp-app/src/lib/database.types.ts`, as you did for `payment_intents` in G1-V4.

## 6. The adapter: `payment-gateway.ts`

File: `backend/supabase/functions/api/payment-gateway.ts`. Four edits.

**6.1 Add an optional method to the interface**, so providers that must be asked for a status (Pesapal) can be, while the fake provider is untouched:

```ts
export type PaymentGateway = {
  name: string;
  supports(method: string): boolean;
  createIntent(input: CreateIntentInput): Promise<CreateIntentResult>;
  verifyEvent(rawBody: string, headers: Headers): Promise<GatewayEvent | null>;
  /** Asks the provider for one payment's current state. null means still open. */
  fetchStatus?(providerReference: string): Promise<GatewayEvent | null>;
};
```

**6.2 Add the Pesapal adapter** below `createFakeGateway`:

```ts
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

  async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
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
    const problem = response.ok ? pesapalError(body) : `HTTP ${response.status}`;
    if (problem) throw new Error(`Pesapal ${path} failed: ${problem}`);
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
      );
      return toEvent(status, providerReference);
    },
  };
}
```

**6.3 Register it in `getPaymentGateway()`**, and stop unknown provider names from silently falling back to `fake`:

```ts
let pesapalGateway: PaymentGateway | null = null;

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
    default:
      // This used to warn and use `fake`, which approves instantly. A typo in production
      // must not mark bookings paid without any money moving.
      throw new Error(`PAYMENT_PROVIDER=${provider} has no adapter`);
  }
}

```

**6.4** `APP_METHODS` (already in the file) stays as is. Pesapal's hosted page offers every method it supports, so the method the customer picks in the app is a preference stored on the intent, not an instruction. The SubmitOrderRequest page I read has no field for pre-selecting a method or passing a mobile money number, so the number entered in the app is not used by Pesapal.

## 7. The API: `index.ts`

File: `backend/supabase/functions/api/index.ts`. The existing `/payments/webhook` route stays exactly as it is, so the 15 contract tests keep passing.

**7.1 Wire the adapter to the database.** Change the import near the top, and add this straight after `const admin = createClient(...)`:

```ts
import { configurePaymentGateway, getPaymentGateway, type GatewayEvent } from './payment-gateway.ts';

configurePaymentGateway({
  ipnStore: {
    async get(environment, url) {
      const { data } = await admin
        .from('payment_gateway_ipn')
        .select('ipn_id')
        .eq('provider', 'pesapal').eq('environment', environment).eq('url', url)
        .maybeSingle();
      return data?.ipn_id ?? null;
    },
    async put(environment, url, ipnId) {
      await admin.from('payment_gateway_ipn')
        .upsert({ provider: 'pesapal', environment, url, ipn_id: ipnId });
    },
  },
});
```

**7.2 Carry `checkout_url` through.** Around line 1774, add it to the column list and the row type, and expose it in `intentPayload`:

```ts
const INTENT_COLUMNS = '..., settled_at, checkout_url';   // append to the existing string
// IntentRow:   checkout_url: string | null;
// intentPayload, inside `intent: { ... }`:   checkoutUrl: intent.checkout_url,
```

In `POST /bookings/:id/payments/intents` (around line 1990), save it with the provider reference:

```ts
.update({ provider_reference: start.providerReference, checkout_url: start.checkoutUrl ?? null })
```

A retried request with the same `Idempotency-Key` already returns `intentPayload`, so it now carries the same `checkoutUrl` and the app can reopen the page.

**7.3 Add the shared helpers** just before the `GET /payments/intents/:id` route:

```ts
/** Applies a provider's verdict to a still-open intent. Shared by IPN, polling and the desk. */
async function applyGatewayEvent(row: IntentRow, event: GatewayEvent | null): Promise<IntentRow> {
  if (!event || row.status !== 'pending') return row;
  if (event.status === 'failed') {
    await admin.rpc('payment_intent_fail', {
      p_intent_id: row.id,
      p_reason: event.reason ?? 'The provider declined the payment.',
    });
  } else {
    if (Math.round(event.amount) !== money(row.amount)) {
      throw new HTTPException(409, { message: 'The provider amount does not match this payment.', cause: 'amount_mismatch' });
    }
    await settleIntent(row, event.providerReference, event.paidAt);
  }
  const { data } = await admin.from('payment_intents').select(INTENT_COLUMNS).eq('id', row.id).single();
  return (data ?? row) as IntentRow;
}

/** Asks the provider where a pending payment stands. A gateway outage leaves it pending. */
async function refreshFromGateway(intent: IntentRow): Promise<IntentRow> {
  if (intent.status !== 'pending') return intent;
  const gateway = getPaymentGateway();
  if (gateway.name !== intent.provider || !gateway.fetchStatus) return intent;
  try {
    return await applyGatewayEvent(intent, await gateway.fetchStatus(intent.provider_reference));
  } catch (error) {
    console.error('[payments] status refresh failed', intent.id, error);
    return intent;
  }
}
```

Then change one line in `GET /payments/intents/:id`. Refresh **before** expiring, so a customer who paid just before the 30-minute expiry is not marked failed:

```ts
const fresh = await expireIntentIfStale(await refreshFromGateway(intent as IntentRow));
```

**7.4 Add three routes** after `POST /payments/webhook`. The IPN route is public (the `api` function has `verify_jwt = false`) and answers in the exact shape Pesapal documents:

```ts
/** Pesapal IPN. Unsigned and carries no status, so the body is only used to find the payment. */
app.on(['GET', 'POST'], '/payments/pesapal/ipn', async (c) => {
  const url = new URL(c.req.url);
  let trackingId = url.searchParams.get('OrderTrackingId');
  let merchantRef = url.searchParams.get('OrderMerchantReference');
  if (!trackingId && c.req.method === 'POST') {
    const body = (await c.req.json().catch(() => null)) as Record<string, string> | null;
    trackingId = body?.OrderTrackingId ?? null;
    merchantRef = body?.OrderMerchantReference ?? null;
  }
  const reply = (status: 200 | 500) =>
    c.json({ orderNotificationType: 'IPNCHANGE', orderTrackingId: trackingId, orderMerchantReference: merchantRef, status });

  try {
    const gateway = getPaymentGateway();
    if (gateway.name !== 'pesapal' || !gateway.fetchStatus || !trackingId) return reply(500);

    let { data: intent } = await admin.from('payment_intents').select(INTENT_COLUMNS)
      .eq('provider', 'pesapal').eq('provider_reference', trackingId).maybeSingle();
    if (!intent && merchantRef && UUID_PATTERN.test(merchantRef)) {
      // Our intent id is the merchant reference we sent, so it finds the row even if the
      // order_tracking_id was not saved yet.
      ({ data: intent } = await admin.from('payment_intents').select(INTENT_COLUMNS)
        .eq('provider', 'pesapal').eq('id', merchantRef).maybeSingle());
    }
    if (!intent) return reply(500);

    const row = intent as IntentRow;
    await applyGatewayEvent(row, await gateway.fetchStatus(row.provider_reference));
    return reply(200);
  } catch (error) {
    console.error('[payments] pesapal ipn failed', trackingId, error);
    return reply(500);
  }
});

/** Pesapal sends the customer's browser here; this page hands them back to the app. */
const APP_RETURN_URL = Deno.env.get('APP_PAYMENT_RETURN_URL') ?? 'gabfix://payment/return';

app.get('/payments/pesapal/return/:intent', (c) => {
  const target = `${APP_RETURN_URL}?intent=${encodeURIComponent(c.req.param('intent'))}`;
  return c.html(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
      `<title>Back to Gabfix</title><meta http-equiv="refresh" content="0;url=${target}">` +
      `<p style="font-family:sans-serif;text-align:center;margin-top:3rem">Returning to Gabfix… ` +
      `<a href="${target}">Tap here if nothing happens</a></p>`,
  );
});

/** Desk only: ask the provider again and apply the answer. Backs the Reconcile button. */
app.post('/payments/intents/:id/reconcile', async (c) => {
  const { profile } = await session(c);
  if (!isDeskRole(profile.role)) return fail(c, 403, 'forbidden', 'Only the desk can reconcile a payment.');
  const { data: intent } = await admin.from('payment_intents').select(INTENT_COLUMNS)
    .eq('id', c.req.param('id')).maybeSingle();
  if (!intent) return fail(c, 404, 'not_found', 'That payment was not found.');
  const fresh = await refreshFromGateway(intent as IntentRow);
  return c.json(await intentPayload(fresh, await bookingTotal(fresh.booking_id)));
});
```

The polling route doubles as the callback check: when the customer returns from Pesapal's page, the app's next poll asks Pesapal directly, so the app does not depend on the IPN arriving first.
