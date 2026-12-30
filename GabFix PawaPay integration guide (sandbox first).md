# GabFix: PawaPay integration guide (sandbox first)

Dec 30, 2026 · @pryme

## Summary

PawaPay replaces both Pesapal and DPO as one new adapter behind GabFix’s existing `PaymentGateway` interface. You supply one secret, the sandbox API token. Going live later means a new token and base URL, with no code change.

A straight adapter swap is not enough. These problems in the current code would break or weaken real payments:

| Problem | Effect with PawaPay | Fix |
| --- | --- | --- |
| The app treats any provider without a checkout page (except DPO) as a demo | It simulates approval, then reports failure even if the customer pays | Section 5, app |
| `POST /bookings/:id/payments` writes a `paid` row with no gateway | A signed-in customer can mark their own booking paid | Section 5, API |
| Pending payments expire after 30 minutes without a final answer | A late successful payment is refused | Section 5, API |
| Unpaid bookings are cancelled even while a newer attempt is pending | A booking can be cancelled while the customer is paying | Section 6 |
| “Try again” reuses the key of a failed attempt | The customer gets the same failure back | Section 5, app |

Two things change for the business:

- **Visa card payments stop.** PawaPay is mobile money only, so the card option must be hidden until you add a card provider.
- **Tips and late-fee payments are still simulated.** The app never sends them to any gateway today, and this plan does not add that.

## How payments work in the repo today

The backend already separates the provider from the money ledger, so most of it stays. The provider is chosen by `PAYMENT_PROVIDER`: `fake` (default), `pesapal` or `dpo`.

| Piece | Where | What happens to it |
| --- | --- | --- |
| Adapter interface and selector | `backend/supabase/functions/api/payment-gateway.ts` | Keep; add `pawapay`, delete Pesapal and DPO |
| Start, poll and reconcile routes | `api/index.ts`, `/bookings/:id/payments/intents`, `/payments/intents/:id` | Keep, with small edits |
| Settlement | `payment_intent_settle()` and `payment_intent_fail()` in `20261128150000_payment_intents.sql` | Unchanged |
| Provider callbacks | `/payments/pesapal/*`, `/payments/dpo/*` | Replace with two PawaPay routes |
| Customer payment screen | `client-app/src/app/payment/[id].tsx` | Edit |
| Desk reconcile button | `admin-web/src/App.tsx` | Works unchanged |
| Refunds | `refunds` table, filled by `booking_cancel()` | Rows stay `pending`; no code moves money. Add a desk route |

## PawaPay v2 flow and API mapping

GabFix uses direct [deposits](https://docs.pawapay.io/v2/docs/deposits.md): the customer approves a PIN prompt on their phone, with no redirect page.

1. The app sends the method, amount and chosen mobile money number to the intents route.
2. The API saves the intent first. Its UUIDv4 id doubles as the PawaPay `depositId`.
3. The adapter calls `POST /v2/deposits`. `ACCEPTED` means processing, not paid.
4. PawaPay sends a callback when the payment is final. The app also polls GabFix, which asks `GET /v2/deposits/{depositId}`.
5. Only `COMPLETED` settles the money, and only `FAILED` or `NOT_FOUND` fails it. Anything else stays pending.

| GabFix | PawaPay |
| --- | --- |
| `mtn_momo` | `MTN_MOMO_UGA` |
| `airtel_money` | `AIRTEL_OAPI_UGA` |
| `visa_card` | Not supported |
| `intentId` | `depositId` |
| Booking reference | `clientReferenceId` |
| `{Booking ID} ({Customer name})` | `customerMessage` (max 22 chars; the name is cut to fit) |
| `07XXXXXXXX` | `2567XXXXXXXX` |

Amounts are sent as whole-shilling strings in `UGX`. Airtel Uganda does not accept decimals, per the [providers list](https://docs.pawapay.io/v2/docs/providers.md).

The callback body is never trusted. GabFix re-reads the status with your token, so [request and callback signatures](https://docs.pawapay.io/v2/docs/signatures.md) can stay off in sandbox.

## Environment variables and where they go

All payment variables are server-side and belong to the `api` Edge Function. Nothing goes in `client-app`, `erp-app` or `admin-web`, and no `EXPO_PUBLIC_` or `VITE_` variable is needed.

| Variable | Sandbox value | Who provides it |
| --- | --- | --- |
| `PAYMENT_PROVIDER` | `pawapay` | Already filled in |
| `PAWAPAY_API_TOKEN` | your token | **You**, from the [sandbox dashboard](https://dashboard.sandbox.pawapay.io/) |
| `PAWAPAY_BASE_URL` | `https://api.sandbox.pawapay.io` | Already filled in |

**Local:** append these lines to `backend/supabase/.env.local`. The same template is supplied as `backend/supabase/.env.example`.

```bash
PAYMENT_PROVIDER=pawapay
PAWAPAY_API_TOKEN=
PAWAPAY_BASE_URL=https://api.sandbox.pawapay.io
```

```bash
cd backend
npx supabase functions serve api --env-file supabase/.env.local --no-verify-jwt
```

Your `backend/.gitignore` ignores `.env.*`, which would also hide the template. The supplied `.gitignore` adds `!supabase/.env.example`.

**Hosted project (`<SUPABASE_PROJECT_REF>`):** Supabase secrets, not a file in the repo.

```bash
cd backend
npx supabase secrets set PAYMENT_PROVIDER=pawapay PAWAPAY_API_TOKEN="<token>" \
  PAWAPAY_BASE_URL=https://api.sandbox.pawapay.io --project-ref <SUPABASE_PROJECT_REF>
```

Remove any old `PESAPAL_*` and `DPO_*` secrets with `npx supabase secrets unset`. If `PAYMENT_PROVIDER` is missing, the API falls back to `fake`, which approves every payment.

**PawaPay dashboard:** callback URLs are set there, not in env variables.

| Callback | URL |
| --- | --- |
| Deposits | `https://<SUPABASE_PROJECT_REF>.supabase.co/functions/v1/api/payments/pawapay/callback` |
| Refunds | `https://<SUPABASE_PROJECT_REF>.supabase.co/functions/v1/api/payments/pawapay/refund-callback` |

The dashboard requires all four fields (Checkouts, Deposits, Payouts, Refunds). GabFix uses only deposits and refunds. Put the Deposits URL in Checkouts and Payouts too. The callback route ignores IDs that are not pending deposits and returns `{"ok":true}`. These URLs are fixed Supabase URLs. Sandbox and production use the same URLs.

Local testing needs no callback or tunnel, because polling reads the status.

## Code changes, file by file

Make these changes on a branch. API paths are relative to `backend/supabase/functions/`.

### New file: api/pawapay.ts

This adapter passed a type check and mocked-response tests. It has not been run against your sandbox account.

```typescript
import type { GatewayEvent, PaymentGateway } from './payment-gateway.ts';

const PROVIDERS: Record<string, string> = {
  mtn_momo: 'MTN_MOMO_UGA',
  airtel_money: 'AIRTEL_OAPI_UGA',
};

const REASONS: Record<string, string> = {
  PAYMENT_NOT_APPROVED: 'The payment was not approved on your phone.',
  INSUFFICIENT_BALANCE: 'Your mobile money balance is too low.',
  PAYER_LIMIT_REACHED: 'Your wallet has reached its transaction limit.',
  PAYER_NOT_FOUND: 'That number has no mobile money wallet on this network.',
  INVALID_PHONE_NUMBER: 'That phone number is not valid for this network.',
  AMOUNT_OUT_OF_BOUNDS: 'That amount is outside the mobile money limits.',
  PROVIDER_TEMPORARILY_UNAVAILABLE: 'This network is unavailable right now. Try again later.',
};
const explain = (code?: string) => REASONS[code ?? ''] ?? 'The payment did not go through.';

/** 07XXXXXXXX, 7XXXXXXXX or 2567XXXXXXXX become 2567XXXXXXXX. */
export const toMsisdn = (phone: string): string | null => {
  const match = phone.replace(/\D/g, '').match(/^(?:256|0)?(7\d{8})$/);
  return match ? `256${match[1]}` : null;
};

export type PawaPayConfig = { token: string; baseUrl: string };

export function pawaPayConfig(): PawaPayConfig {
  const token = Deno.env.get('PAWAPAY_API_TOKEN');
  const baseUrl = Deno.env.get('PAWAPAY_BASE_URL');
  if (!token || !baseUrl) {
    throw new Error('PAWAPAY_API_TOKEN and PAWAPAY_BASE_URL are required when PAYMENT_PROVIDER=pawapay');
  }
  return { token, baseUrl: baseUrl.replace(/\/$/, '') };
}

async function call(config: PawaPayConfig, path: string, init: RequestInit = {}) {
  const response = await fetch(`${config.baseUrl}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(20_000),
  });
  return { http: response.status, body: (await response.json().catch(() => null)) as any };
}

/** 'unknown' means check the status later; never treat it as failed. */
export async function initiateRefund(
  config: PawaPayConfig, refundId: string, depositId: string, amount: number,
): Promise<'sent' | 'rejected' | 'unknown'> {
  try {
    const { body } = await call(config, '/v2/refunds', {
      method: 'POST',
      body: JSON.stringify({ refundId, depositId, amount: String(amount), currency: 'UGX' }),
    });
    if (body?.status === 'ACCEPTED' || body?.status === 'DUPLICATE_IGNORED') return 'sent';
    if (body?.status === 'REJECTED') {
      console.error('[pawapay] refund rejected', refundId, body.failureReason);
      return 'rejected';
    }
  } catch (error) {
    console.error('[pawapay] refund unclear', refundId, error);
  }
  return 'unknown';
}

export async function refundState(
  config: PawaPayConfig, refundId: string,
): Promise<'refunded' | 'failed' | 'open'> {
  const { http, body } = await call(config, `/v2/refunds/${encodeURIComponent(refundId)}`);
  if (http !== 200) throw new Error(`PawaPay refund check failed: HTTP ${http}`);
  if (body?.status === 'NOT_FOUND' || body?.data?.status === 'FAILED') return 'failed';
  return body?.data?.status === 'COMPLETED' ? 'refunded' : 'open';
}

export function createPawaPayGateway(config: PawaPayConfig): PaymentGateway {
  /** null means still open. Only PawaPay's own answer closes a payment. */
  async function lookup(id: string): Promise<GatewayEvent | null> {
    const { http, body } = await call(config, `/v2/deposits/${encodeURIComponent(id)}`);
    if (http !== 200) throw new Error(`PawaPay status check failed: HTTP ${http}`);
    if (body?.status === 'NOT_FOUND') {
      return { providerReference: id, status: 'failed', amount: 0, reason: 'The request never reached the network.' };
    }
    const deposit = body?.data;
    if (deposit?.status === 'COMPLETED') {
      if (deposit.currency !== 'UGX') throw new Error(`PawaPay collected ${deposit.currency}, expected UGX`);
      return { providerReference: id, status: 'paid', amount: Number(deposit.amount) };
    }
    if (deposit?.status === 'FAILED') {
      return { providerReference: id, status: 'failed', amount: 0, reason: explain(deposit.failureReason?.failureCode) };
    }
    return null; // ACCEPTED, PROCESSING, IN_RECONCILIATION or anything new
  }

  return {
    name: 'pawapay',
    supports: (method) => method in PROVIDERS,

    async createIntent(input) {
      const id = input.intentId; // UUIDv4, already saved on the intent row
      const base = {
        provider: 'pawapay',
        providerReference: id,
        instructions: `Approve the UGX ${input.amount.toLocaleString('en-UG')} prompt on your phone with your mobile money PIN.`,
      };
      const msisdn = toMsisdn(input.phone ?? '');
      if (!msisdn) return { ...base, status: 'failed', reason: explain('INVALID_PHONE_NUMBER') };

      try {
        const { body } = await call(config, '/v2/deposits', {
          method: 'POST',
          body: JSON.stringify({
            depositId: id,
            amount: String(input.amount),
            currency: 'UGX',
            payer: { type: 'MMO', accountDetails: { phoneNumber: msisdn, provider: PROVIDERS[input.method] } },
            clientReferenceId: input.bookingReference,
            customerMessage: 'Gabfix', // 4-22 letters, digits or spaces
          }),
        });
        if (body?.status === 'ACCEPTED' || body?.status === 'DUPLICATE_IGNORED') {
          return { ...base, status: 'pending' };
        }
        if (body?.status === 'REJECTED') {
          console.error('[pawapay] rejected', id, body.failureReason);
          return { ...base, status: 'failed', reason: explain(body.failureReason?.failureCode) };
        }
      } catch (error) {
        console.error('[pawapay] initiation unclear', id, error);
      }

      // Timeout or UNKNOWN_ERROR: the deposit may exist, so ask before deciding.
      try {
        const event = await lookup(id);
        if (event?.status === 'failed') return { ...base, status: 'failed', reason: event.reason };
      } catch (error) {
        console.error('[pawapay] status unknown, leaving pending', id, error);
      }
      return { ...base, status: 'pending' };
    },

    // Callbacks are not trusted: the callback route re-reads the status with our token.
    verifyEvent: async () => null,
    fetchStatus: lookup,
  };
}
```

### api/payment-gateway.ts

Delete the whole Pesapal section, `configurePaymentGateway`, the `dpo.ts` import, and the `pesapal` and `dpo` cases. Then add:

```typescript
import { createPawaPayGateway, pawaPayConfig } from './pawapay.ts';

// in CreateIntentResult
  /** Why an attempt failed at once. */
  reason?: string;

// in the switch inside getPaymentGateway()
    case 'pawapay':
      return createPawaPayGateway(pawaPayConfig());
```

### api/index.ts: edit what exists

Remove the `configurePaymentGateway` import and its call near the top. Delete the `/payments/pesapal/*` and `/payments/dpo/*` routes and `APP_RETURN_URL`. Then make these edits.

```typescript
import { initiateRefund, pawaPayConfig, refundState } from './pawapay.ts';

// expireIntentIfStale: only PawaPay may close a PawaPay payment
  if (intent.status !== 'pending' || intent.provider === 'pawapay' ||
      new Date(intent.expires_at).getTime() > Date.now()) {
    return intent;
  }

// POST /bookings/:id/payments, after reading the profile: stop customers marking bookings paid
  if (!isDeskRole(profile.role)) {
    return fail(c, 403, 'forbidden', 'Only the desk can record a payment by hand.');
  }

// POST /bookings/:id/payments/intents: add phone to the body type, then read it
    | { amount?: unknown; method?: unknown; kind?: unknown; phone?: unknown }
  const payerPhone = normalizePhone(body?.phone);

// same route, after the Idempotency-Key block: never open a second prompt
  const { data: open } = await admin.from('payment_intents').select(INTENT_COLUMNS)
    .eq('booking_id', booking.id).eq('provider', 'pawapay').eq('status', 'pending').maybeSingle();
  if (open) {
    const fresh = await refreshFromGateway(open as IntentRow);
    if (fresh.status === 'pending') return c.json(await intentPayload(fresh, total), 201);
  }

// same route, in gateway.createIntent({...})
      phone: payerPhone || customer?.phone || null,

// same route, where start.status === 'failed'
    await admin.rpc('payment_intent_fail', {
      p_intent_id: intentId,
      p_reason: start.reason ?? 'The provider declined the payment.',
    });
```

### api/index.ts: new routes

The first two are public callbacks; `verify_jwt = false` is already set for `api`. The third lets the desk send a pending refund, or re-check one already sent. A refund larger than one deposit is split, and the remainder stays pending for a second send.

```typescript
app.post('/payments/pawapay/callback', async (c) => {
  const body = (await c.req.json().catch(() => null)) as { depositId?: unknown } | null;
  const depositId = typeof body?.depositId === 'string' ? body.depositId : '';
  if (!UUID_PATTERN.test(depositId)) return c.json({ ok: true });
  try {
    const { data, error } = await admin.from('payment_intents').select(INTENT_COLUMNS)
      .eq('provider', 'pawapay').eq('provider_reference', depositId).maybeSingle();
    if (error) throw error;
    if (data) {
      const row = data as IntentRow;
      const gateway = getPaymentGateway();
      if (row.status === 'pending' && gateway.name === 'pawapay' && gateway.fetchStatus) {
        await applyGatewayEvent(row, await gateway.fetchStatus(depositId));
      }
    }
    return c.json({ ok: true });
  } catch (error) {
    console.error('[payments] pawapay callback failed', depositId, error);
    return c.json({ ok: false }, 500); // PawaPay retries
  }
});

async function syncRefund(refundId: string): Promise<string> {
  const state = await refundState(pawaPayConfig(), refundId);
  if (state === 'open') return 'pending';
  const { error } = await admin.from('refunds')
    .update({ status: state, refunded_at: state === 'refunded' ? new Date().toISOString() : null })
    .eq('provider', 'pawapay').eq('provider_reference', refundId).eq('status', 'pending');
  if (error) throw error;
  return state;
}

app.post('/payments/pawapay/refund-callback', async (c) => {
  const body = (await c.req.json().catch(() => null)) as { refundId?: unknown } | null;
  const refundId = typeof body?.refundId === 'string' ? body.refundId : '';
  if (!UUID_PATTERN.test(refundId)) return c.json({ ok: true });
  try {
    const { data } = await admin.from('refunds').select('id')
      .eq('provider', 'pawapay').eq('provider_reference', refundId).maybeSingle();
    if (data) await syncRefund(refundId);
    return c.json({ ok: true });
  } catch (error) {
    console.error('[payments] pawapay refund callback failed', refundId, error);
    return c.json({ ok: false }, 500);
  }
});

app.post('/refunds/:id/send', async (c) => {
  const { profile } = await session(c);
  if (!isDeskRole(profile.role)) return fail(c, 403, 'forbidden', 'Only the desk can send a refund.');

  const { data: refund } = await admin.from('refunds')
    .select('id, booking_id, amount, status, provider_reference')
    .eq('id', c.req.param('id')).maybeSingle();
  if (!refund) return fail(c, 404, 'not_found', 'That refund was not found.');
  if (refund.status === 'refunded') return c.json({ status: 'refunded' });
  if (refund.status === 'pending' && refund.provider_reference) {
    return c.json({ status: await syncRefund(refund.provider_reference) });
  }

  const { data: deposits, error: depositsError } = await admin.from('payment_intents')
    .select('provider_reference, payment_id, amount')
    .eq('booking_id', refund.booking_id).eq('provider', 'pawapay').eq('status', 'paid');
  const { data: used, error: usedError } = await admin.from('refunds').select('payment_id, amount')
    .eq('booking_id', refund.booking_id).neq('id', refund.id).neq('status', 'failed')
    .not('provider_reference', 'is', null);
  if (depositsError || usedError) return fail(c, 500, 'refund_read', 'Could not check earlier refunds.');

  const deposit = (deposits ?? [])
    .map((d) => ({
      ...d,
      left: money(d.amount) - (used ?? []).filter((u) => u.payment_id === d.payment_id)
        .reduce((sum, u) => sum + money(u.amount), 0),
    }))
    .filter((d) => d.left > 0)
    .sort((a, b) => b.left - a.left)[0];
  if (!deposit) return fail(c, 409, 'no_deposit', 'There is no PawaPay payment left to refund.');

  const config = pawaPayConfig();
  const wanted = money(refund.amount);
  const amount = Math.min(wanted, deposit.left);
  const refundId = crypto.randomUUID();

  // Save the id before calling PawaPay; the filters stop two clicks sending twice.
  let claim = admin.from('refunds')
    .update({ provider: 'pawapay', provider_reference: refundId, payment_id: deposit.payment_id, amount, status: 'pending' })
    .eq('id', refund.id).eq('status', refund.status);
  claim = refund.provider_reference
    ? claim.eq('provider_reference', refund.provider_reference)
    : claim.is('provider_reference', null);
  const { data: claimed } = await claim.select('id').maybeSingle();
  if (!claimed) return fail(c, 409, 'refund_busy', 'This refund is already being sent.');

  if (wanted > amount) {
    const { error } = await admin.from('refunds').insert({
      booking_id: refund.booking_id, amount: wanted - amount, method: 'app',
      reason: `Remainder of refund ${refund.id}`, status: 'pending',
    });
    if (error) console.error('[payments] refund remainder not saved', refund.id, wanted - amount, error);
  }

  const result = await initiateRefund(config, refundId, deposit.provider_reference, amount);
  if (result === 'rejected') await admin.from('refunds').update({ status: 'failed' }).eq('id', refund.id);
  return c.json({ status: result === 'rejected' ? 'failed' : 'pending', amount, remaining: wanted - amount }, 202);
});
```

The admin web has no refund button yet, so call this route directly until you add one.

### client-app/src/lib/api/bookings.ts

Send the chosen number, and start a fresh attempt when the saved key belongs to a failed one. In `startBookingPaymentIntent`, widen the input type and replace the body after the `hasApiBaseUrl` check:

```typescript
  input: { amount: number; method: string; kind: 'deposit' | 'balance'; phone?: string },

  const attempt = `${reference}:${input.kind}:${input.amount}:${input.method}:${input.phone ?? ''}`;
  const send = () => {
    const key = openPaymentKeys.get(attempt) ?? `payment-${attempt}-${Date.now()}`;
    openPaymentKeys.set(attempt, key);
    return apiRequest<PaymentIntentState>(
      `/bookings/${encodeURIComponent(reference)}/payments/intents`,
      { method: 'POST', idempotencyKey: key, body: input },
    );
  };
  try {
    const reused = openPaymentKeys.has(attempt);
    const state = await send();
    if (!reused || state.intent.status !== 'failed') return state;
    openPaymentKeys.delete(attempt);
    return await send();
  } catch {
    openPaymentKeys.delete(attempt);
    return null;
  }
```

`recordBookingPayment` builds the same `attempt` string; update it to match.

### client-app/src/app/payment/\[id\].tsx

Pass `phone` to `startBookingPaymentIntent` and add it to the effect’s dependencies. Then replace everything from `const url = ...` to the end of `run` with:

```typescript
      // Only the local fake adapter is simulated.
      if (started.intent.provider === 'fake' && started.intent.status === 'pending') {
        setPhase('demo');
        return;
      }
      setPhase('hosted');
      setHostedUrl(null);
      setInstructions(started.instructions ?? null);

      const settled = await awaitBookingPaymentIntent(started.intent.id);
      if (cancelled) return;
      if (settled?.intent.status === 'paid') {
        setStatus('approved');
        successHaptic();
      } else if (settled?.intent.status === 'failed') {
        setStatus('failed');
        if (holdsBooking) markPaymentFailed(bookingId);
      } else {
        // Still open: never say that no money left the account.
        setInstructions('Still waiting for your network. Do not pay again; check this booking shortly.');
      }
```

In the `phase === 'hosted'` view, change the title to “Approve the payment on your phone”. Replace the two lines that mention the Pesapal page with PIN prompt steps.

### Hide Visa

Remove `visa_card` from the choices offered in these files. Keep it in the types, so past payments still display.

- `client-app/src/app/book/[slug]/review.tsx` (`payNowMethods`)
- `client-app/src/components/wallet/payment-method-sheet.tsx` and `add-method-sheet.tsx`
- `client-app/src/app/profile/payments.tsx`
- `client-app/src/app/booking/[id]/rate.tsx`

### Clean up and copy

- Delete `api/dpo.ts`, `api/dpo_test.ts` and `backend/tests/pesapal-gateway.test.mjs`.
- In `backend/tests/api-contract.test.mjs`, the receipt test records a payment as a customer. Point it at `/bookings/${bookingId}/payments/intents`.
- In `admin-web/src/content/privacy-policy.ts`, remove the Visa and card wording and name PawaPay as the mobile money processor.

## Database migration

One migration is needed; the existing `refunds` columns already hold the PawaPay ids. First check for open attempts from the old providers, and resolve them in their dashboards:

```sql
select id, provider, amount, created_at from public.payment_intents
where status = 'pending' and provider in ('pesapal', 'dpo');
```

Then add `backend/supabase/migrations/20261230090000_pawapay.sql`:

```sql
-- One open PawaPay prompt per booking.
create unique index if not exists payment_intents_one_open_pawapay_idx
  on public.payment_intents (booking_id)
  where status = 'pending' and provider = 'pawapay';

-- Same as before, but never cancels while an attempt is still pending.
create or replace function public.bookings_expire_unpaid()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ids uuid[];
begin
  with expired as (
    select b.id
      from public.bookings b
     where b.status in ('requested', 'awaiting_confirmation', 'confirmed', 'scheduled')
       and b.created_at < now() - interval '30 minutes'
       and not exists (
         select 1 from public.payments p
          where p.booking_id = b.id and p.status = 'paid')
       and not exists (
         select 1 from public.payment_intents i
          where i.booking_id = b.id and i.status = 'pending')
       and exists (
         select 1 from public.payment_intents i
          where i.booking_id = b.id and i.status = 'failed'
            and i.created_at < now() - interval '30 minutes')
  )
  select coalesce(array_agg(id), '{}') into v_ids from expired;

  if array_length(v_ids, 1) is null then
    return 0;
  end if;

  update public.bookings
     set status = 'cancelled', cancel_reason = 'Payment not completed', updated_at = now()
   where id = any (v_ids);

  insert into public.booking_status_history (booking_id, from_status, to_status, note)
  select id, 'confirmed'::public.booking_status, 'cancelled'::public.booking_status,
         'Payment not completed within 30 minutes'
    from unnest(v_ids) as id;

  return array_length(v_ids, 1);
end;
$$;
```

```bash
cd backend
npx supabase migration up          # local
npx supabase db push               # hosted
npx supabase functions deploy api
```

## Sandbox setup and testing

Sandbox needs no onboarding and moves no money. No PIN prompt appears; the [test number](https://docs.pawapay.io/v2/docs/test_numbers.md) decides the result.

1. Create a [sandbox account](https://dashboard.sandbox.pawapay.io/#/merchant-signup) and generate an API token.
2. Put the token in `.env.local`, apply the migration and serve the function.
3. After deploying, set the two callback URLs from Section 4 in the dashboard.
4. Pay from the app with the numbers below.

| Network | Number to type | Expected result |
| --- | --- | --- |
| MTN | `0783456789` | Paid |
| MTN | `0783456019` | Failed: wallet limit reached |
| MTN | `0783456029` | Failed: no wallet found |
| MTN | `0783456069` | Failed: unspecified |
| MTN | `0783456129` | Stays pending |
| Airtel | `0753456789` | Paid |
| Airtel | `0753456039` | Failed: not approved |
| Airtel | `0753456049` | Failed: insufficient balance |
| Airtel | `0753456129` | Stays pending |

Done means all of these hold:

- [ ] A paid attempt writes exactly one `payments` row, even if the callback repeats.
- [ ] A failed attempt shows its reason, and “Try again” opens a new attempt.
- [ ] A pending attempt is still pending after 30 minutes, and the booking is not cancelled.
- [ ] A second tap while pending creates no second deposit.
- [ ] The desk Reconcile button settles a payment whose callback was missed.
- [ ] A refund sent from `/refunds/:id/send` ends as `refunded`.
- [ ] A customer calling `POST /bookings/:id/payments` gets 403.

To check the token on its own, this lists the providers enabled on your account:

```bash
curl "https://api.sandbox.pawapay.io/v2/active-conf?country=UGA&operationType=DEPOSIT" \
  -H "Authorization: Bearer $PAWAPAY_API_TOKEN"
```

## Going to production

PawaPay says the [base URL and token](https://docs.pawapay.io/v2/docs/going_live.md) are the only values that differ between sandbox and production.

- [ ] Finish onboarding in the sandbox account to get production access.
- [ ] Set `PAWAPAY_BASE_URL=https://api.pawapay.io` and a new production `PAWAPAY_API_TOKEN`.
- [ ] Set both callback URLs again in the [production dashboard](https://dashboard.pawapay.io/).
- [ ] Make a small real payment and refund on both MTN and Airtel.
- [ ] Add a scheduled recheck of pending payments and refunds, as PawaPay recommends. The callback and Reconcile button do not cover every missed payment.
- [ ] Decide whether to turn on [signed requests](https://docs.pawapay.io/v2/docs/signatures.md). It needs extra signing code in `pawapay.ts`.
