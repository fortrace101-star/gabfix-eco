# SMS: sending verification codes with Zavu

Covers the **client app** (customers), the **admin dashboard** (`admin-web`) and the **technicians app** (`erp-app`), plus the one backend function (`backend/supabase/functions/api`) that serves all three.

> **How this was written.** From reading the edge function, migrations, the three apps, the tests and the `Auth/` documents. Nothing was run, and no request was sent to Zavu. The only thing this document knows about Zavu is the request you supplied (URL, headers, body). It relies on nothing in the reply except the HTTP status. Check Zavu's own documentation for the reply shape, sender rules and limits before go-live (§12).

---

## 0. At a glance

### The request

Every verification code is sent with this call, made **from the backend only**. The `${code}` in the text is **the variable the function just generated**, in whatever length that function uses. Nothing is fixed, padded or re-generated for the SMS.

```ts
const res = await fetch("https://api.zavu.dev/v1/messages", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: `Bearer ${Deno.env.get("ZAVU_API_KEY")}`,
    "Zavu-Sender": Deno.env.get("ZAVU_SENDER_ID")!,
  },
  body: JSON.stringify({
    to: "+256779740511",                    // the user's registered number, 07… converted to +256…
    channel: "sms_oneway",
    text: `Hey ${firstName}, your Gabfix code is ${code}`,   // `code` = the generated variable
  }),
});
```

### The code is the generated variable

The same value is hashed and stored for checking, texted, and (on a local stack only) echoed to the screen. The SMS never holds a different value from the one the user must type.

| Where it is generated | Variable in scope | Length | What goes into the text |
|---|---|---|---|
| Customer sign-in, sign-up, forgot password (`index.ts`, `/auth/otp/request`) | `code` | 4 digits (`OTP_CODE_LENGTH`) | `Hey Amara, your Gabfix code is 4821` |
| Customer add phone (`customer-phone.ts`, `/me/phone/request`) | `code` | 4 digits | `Hey Amara, your Gabfix code is 4821` |
| Staff sign-in, sign-up, recovery (`staff-access.ts`, `startChallenge`) | `otp` | 6 digits (`OTP_LENGTH`) | `Hey Amara, your Gabfix code is 482913` |
| Staff resend (`staff-access.ts`, resend handler) | `newOtp` | 6 digits | `Hey Amara, your Gabfix code is 482913` |

If a length is changed later (for example customers moving to 6 digits, Q5), the text follows automatically, because it only ever receives the variable.

### Where codes are generated

There are four places, in three source files, serving three apps:

| # | Backend site | Used by | Flows | Code | Name for the greeting |
|---|---|---|---|---|---|
| 1 | `index.ts` → `POST /auth/otp/request` | **client app** | Sign-up verification, sign-in with an SMS code, forgot password | 4 digits | `profiles.full_name`, looked up by phone |
| 2 | `customer-phone.ts` → `POST /me/phone/request` | **client app** | Add a phone number to an account | 4 digits | the signed-in profile's `full_name` |
| 3 | `staff-access.ts` → `startChallenge()` | **admin dashboard** and **technicians app** | Staff sign-in, sign-up, password recovery | 6 digits | sign-up: `payload.fullName`; sign-in and recovery: the profile's `full_name` |
| 4 | `staff-access.ts` → the resend handler | **admin dashboard** and **technicians app** | "Send a new code" | 6 digits | the challenge's `payload.fullName` or its profile's `full_name` |

Not sent by SMS, on purpose: staff **invite**, **recovery** and **owner** codes. People hand those over (see `Auth 2.md`); only the OTP that follows them is texted.

### What changes

| | Today | After |
|---|---|---|
| Customer OTP | Never sent. Logged to the console and returned to the app | Sent by Zavu to the registered number. Never returned or logged in production |
| Staff OTP | Sent only through a webhook that was never connected; fails closed | Sent by Zavu through the same seam |
| Message | Staff: "Your Gabfix verification code is … Valid for 10 minutes." Customers: none | `Hey <first name>, your Gabfix code is <code>` for everyone |
| Debug and default codes | See the findings below: they are reachable in production | Allowed only on a local stack (or an explicit staging flag) **and** only while Zavu is not configured |
| Sending code | Three places | One module, `sms.ts` |

### Read this first: two security holes this work must close

Both are in the current customer code, and both disappear only if the integration is done as described here (§1 S2 and S3). They matter more than the SMS itself.

1. `POST /auth/otp/request` **always returns the code in its response**, in every environment. Anyone can ask for a code for any customer's phone number, read it from the response, and sign in as that customer.
2. The customer default code `1234` is accepted whenever `OTP_SMS_PROVIDER` is unset, which includes a production project that has not set it.

---

## 1. Current state (verified in the code)

| # | Finding | Evidence | Consequence |
|---|---|---|---|
| S1 | **No SMS is sent anywhere.** Customers: the code is inserted, logged and returned. Staff: `sendSms()` posts to `STAFF_SMS_WEBHOOK_URL`, which is not set, so it fails closed. | `index.ts` ("No SMS provider is connected yet (D12)"), `staff-access.ts` `sendSms` | Phone verification is not real yet. Staff cannot sign in on a hosted project. |
| S2 | **`/auth/otp/request` always returns `debugCode`** and logs `OTP for <phone>: <code>`. The `OTP_DEBUG_RESPONSE` guard is not applied on this route (it is applied on `/me/phone/request`). | `index.ts` ~line 770: `return c.json({ ok: true, debugCode: code })` | **Account takeover by phone number in production.** Also writes codes into logs. |
| S3 | `OTP_DEBUG_RESPONSE` is true when `OTP_SMS_PROVIDER` is **absent**, and `OTP_DEFAULT_CODE` becomes `1234` whenever it is true. `/auth/otp/verify` and the shared `checkPhoneOtp` accept it for any phone. | `index.ts` lines ~488–500, `customer-phone.ts` | In production without that variable set, `1234` signs in as any customer. |
| S4 | The client app shows the code on screen. `add-phone.tsx` renders `Debug code: {debugCode ?? '—'}` unconditionally; `otp.tsx` renders `debugCode` whenever it is present. The dashboard and technicians app correctly gate theirs on `import.meta.env.DEV` / `__DEV__`. | `add-phone.tsx` ~line 80, `otp.tsx` ~line 125 | With S2, a production user sees the code on the verify screen. |
| S5 | Customer sends have only a 60-second per-phone limit. No per-IP or daily limit. | `/auth/otp/request` | Once SMS costs money, anyone can drain the balance by requesting codes for many numbers (SMS pumping). |
| S6 | `/auth/otp/request` accepts **any** phone, even one with no account, and stores a code for it. | same | It would text strangers, and it lets a caller probe which numbers are registered through timing and `account_not_found` behaviour. |
| S7 | `sms_not_configured` is thrown as a plain `Error`. The global `onError` turns that into **500 `internal_error`**, not the 503 the comments and the Runbook describe. | `staff-access.ts` line 225, `index.ts` `app.onError` | The person sees "Something went wrong" instead of a useful message. |
| S8 | The staff message text is duplicated in two places (send and resend) and has no name. The webhook has no timeout. | `staff-access.ts` ~lines 321 and 1106 | Easy to drift; a slow provider can hang sign-in. |
| S9 | Customer codes are 4 digits (`OTP_CODE_LENGTH = 4`), staff codes 6. | both files | Not changed here; see Q5. |

Existing tests depend on the local echo (`debugCode`) in `backend/tests/staff-access.test.mjs` and `api-contract.test.mjs`. They keep working on a local stack because Zavu is not configured there.

---

## 2. Design

### 2.1 Decisions

| # | Decision | Why |
|---|---|---|
| D-S1 | One module, `sms.ts`, is the only code that talks to Zavu. | One place to change the provider, the message, the timeout and the logging. |
| D-S2 | Secrets: `ZAVU_API_KEY` and `ZAVU_SENDER_ID`, plus an optional `ZAVU_API_URL` (default `https://api.zavu.dev/v1/messages`) so tests can point at a stub. | Keeps the key out of code and out of every app. |
| D-S3 | Text is exactly `Hey ${firstName}, your Gabfix code is ${code}`. | Your format. |
| D-S4 | First name = first word of `full_name`, letters, apostrophes and hyphens only, at most 20 characters, otherwise `there`. | Keeps every message one SMS segment (about 52 characters at most) and avoids odd characters. |
| D-S5 | One rule decides whether a code may be echoed or a default code accepted: `debugAllowed()` is true only when Zavu is **not** configured **and** (the stack is local **or** `OTP_DEBUG=true`). | Closes S2 and S3 for good: configuring Zavu turns debug off everywhere. |
| D-S6 | On a hosted project with no Zavu keys, sending **fails closed** with a clear 503 `sms_not_configured`. | No silent fallback to echo. |
| D-S7 | Customer requests are text-only for **existing active customer accounts**. For any other number the response is the same `{ ok: true }` and nothing is stored or sent. | Stops texting strangers (S6) and cuts the pumping surface (S5). |
| D-S8 | Limits in front of every send: per IP per hour and per phone per day, using the existing `throttle()`. A daily send cap stops a runaway bill. | S5. |
| D-S9 | One attempt, 8-second timeout, no automatic retry. A failure returns 502 `sms_send_failed` and the person taps Resend. | A retry could deliver two codes. |
| D-S10 | Logs never contain the code, the text, the full number or Zavu's reply body, only the HTTP status. | The code is a credential. |
| D-S11 | An `sms_events` table records each attempt (time, purpose, masked number, outcome). | Cost visibility, abuse detection and the daily cap. No codes, no text. |

### 2.2 How a code travels

```
 App (client / dashboard / technicians)
      │  asks the backend: sign in, sign up, add phone, resend
      ▼
 Edge function ── generates the code, stores only its hash ── looks up the person's first name
      │
      │  sms.ts  →  POST https://api.zavu.dev/v1/messages
      │             Authorization: Bearer <ZAVU_API_KEY>      (from the environment)
      │             Zavu-Sender:   <ZAVU_SENDER_ID>           (from the environment)
      │             { to: "+2567…", channel: "sms_oneway", text: "Hey Amara, your Gabfix code is 482913" }
      ▼
 Zavu ──► the person's phone ──► they type the code in the app ──► the backend checks the hash
```

### 2.3 Which mode applies

| Zavu keys set | Local stack or `OTP_DEBUG=true` | Result |
|---|---|---|
| Yes | any | Code is **sent by SMS**. Never returned, never logged. Default code disabled |
| No | Yes | **Local echo**: code returned in the response and shown on screen in dev builds. Customer default code allowed |
| No | No (hosted) | **503 `sms_not_configured`**. Nothing is echoed |

---

## 3. The shared module: `sms.ts`

**New file:** `backend/supabase/functions/api/sms.ts`. It holds the Zavu call, the first-name rule, the debug rule, the spend cap and the error mapping. Nothing else in the project talks to Zavu.

```ts
// backend/supabase/functions/api/sms.ts
//
// The only place that talks to Zavu. Used by the customer OTP routes (index.ts,
// customer-phone.ts) and the staff OTP flow (staff-access.ts).
//
// Secrets (function secrets on a hosted project, backend/supabase/.env.local locally;
// never in code, never in an app):
//   ZAVU_API_KEY    bearer token for the Zavu API
//   ZAVU_SENDER_ID  value of the Zavu-Sender header
//   ZAVU_API_URL    optional; defaults to the live endpoint. Tests point it at a local stub.
//   SMS_DAILY_CAP   optional; max messages in any 24 hours (default 500, 0 = no cap)
//   OTP_DEBUG       optional; "true" allows local-style echo on a non-local project (staging only)

import { HTTPException } from 'npm:hono@4/http-exception';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

const ZAVU_DEFAULT_URL = 'https://api.zavu.dev/v1/messages';
const SEND_TIMEOUT_MS = 8_000;
const PRUNE_AFTER_DAYS = 90;

export type SmsPurpose =
  | 'customer_otp'      // sign-up verification, SMS sign-in, forgot password
  | 'customer_phone'    // add a phone to an account
  | 'staff_login'
  | 'staff_signup'
  | 'staff_recover'
  | 'staff_resend';

export class SmsError extends Error {
  constructor(readonly code: 'sms_not_configured' | 'sms_send_failed' | 'sms_cap_reached') {
    super(code);
    this.name = 'SmsError';
  }
}

// ---------------------------------------------------------------------------
// Configuration and the debug rule
// ---------------------------------------------------------------------------

export const smsConfigured = (): boolean =>
  Boolean(Deno.env.get('ZAVU_API_KEY')) && Boolean(Deno.env.get('ZAVU_SENDER_ID'));

/** Local Supabase stack: a loopback URL, or the docker service name (no dot in the host). */
export const isLocalStack = (): boolean => {
  const host = (() => {
    try {
      return new URL(Deno.env.get('SUPABASE_URL') ?? '').hostname;
    } catch {
      return '';
    }
  })();
  return host === 'localhost' || host === '127.0.0.1' || (host !== '' && !host.includes('.'));
};

/**
 * The ONLY rule that lets a code be echoed to a client or a default code be accepted.
 *   - Zavu configured            -> never.
 *   - local stack                -> yes.
 *   - anything else              -> only with an explicit OTP_DEBUG=true (staging).
 * (STAFF_OTP_ECHO is honoured as an alias for one release, then removed.)
 */
export const debugAllowed = (): boolean => {
  if (smsConfigured()) return false;
  if (isLocalStack()) return true;
  return Deno.env.get('OTP_DEBUG') === 'true' || Deno.env.get('STAFF_OTP_ECHO') === 'true';
};

// ---------------------------------------------------------------------------
// Message
// ---------------------------------------------------------------------------

/** First word of the full name; letters, apostrophes and hyphens; at most 20 characters. */
export const firstNameOf = (fullName: string | null | undefined): string => {
  const first = (fullName ?? '').trim().split(/\s+/)[0] ?? '';
  const cleaned = first.normalize('NFC').replace(/[^\p{L}'-]/gu, '').slice(0, 20);
  if (!cleaned) return 'there';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
};

/** 07XXXXXXXX (how phones are stored) -> +2567XXXXXXXX. */
export const toE164 = (phone: string): string => {
  if (!/^07\d{8}$/.test(phone)) throw new Error('invalid_phone');
  return `+256${phone.slice(1)}`;
};

/** Your format. `code` is whatever the calling function generated (4 or 6 digits today); it is never altered. */
export const verificationText = (firstName: string, code: string): string =>
  `Hey ${firstName}, your Gabfix code is ${code}`;

// ---------------------------------------------------------------------------
// The Zavu call
// ---------------------------------------------------------------------------

const postToZavu = async (to: string, text: string): Promise<number> => {
  const apiKey = Deno.env.get('ZAVU_API_KEY');
  const sender = Deno.env.get('ZAVU_SENDER_ID');
  if (!apiKey || !sender) throw new SmsError('sms_not_configured');

  const res = await fetch(Deno.env.get('ZAVU_API_URL') ?? ZAVU_DEFAULT_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      'Zavu-Sender': sender,
    },
    body: JSON.stringify({ to, channel: 'sms_oneway', text }),
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
  });
  void res.body?.cancel();          // we rely on the status only; release the connection
  return res.status;
};

/** What the routes call. Checks the daily cap, sends once, records the outcome. */
export async function deliverCode(
  db: SupabaseClient,
  input: { phone: string; name: string | null | undefined; code: string; purpose: SmsPurpose },
): Promise<void> {
  if (!smsConfigured()) throw new SmsError('sms_not_configured');

  if (await capReached(db)) {
    console.error('[sms] daily cap reached');
    await record(db, input, 'cap_reached', null);
    throw new SmsError('sms_cap_reached');
  }

  let status: number | null = null;
  try {
    status = await postToZavu(toE164(input.phone), verificationText(firstNameOf(input.name), input.code));
  } catch (error) {
    // Network error or timeout. Never log the message, the code or the number.
    console.error('[sms] zavu request failed', error instanceof Error ? error.name : 'unknown');
    await record(db, input, 'failed', null);
    throw new SmsError('sms_send_failed');
  }

  if (status < 200 || status >= 300) {
    console.error('[sms] zavu returned', status);          // the status only
    await record(db, input, 'failed', status);
    throw new SmsError('sms_send_failed');
  }
  await record(db, input, 'sent', status);
}

// ---------------------------------------------------------------------------
// Ledger and cap (no codes, no text)
// ---------------------------------------------------------------------------

const capReached = async (db: SupabaseClient): Promise<boolean> => {
  const cap = Number(Deno.env.get('SMS_DAILY_CAP') ?? 500);
  if (!Number.isFinite(cap) || cap <= 0) return false;
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count } = await db
    .from('sms_events')
    .select('id', { count: 'exact', head: true })
    .gte('created_at', since)
    .neq('outcome', 'cap_reached');
  return (count ?? 0) >= cap;
};

const record = async (
  db: SupabaseClient,
  input: { phone: string; purpose: SmsPurpose },
  outcome: 'sent' | 'failed' | 'cap_reached',
  httpStatus: number | null,
): Promise<void> => {
  try {
    await db.from('sms_events').insert({
      purpose: input.purpose,
      phone_last4: input.phone.slice(-4),
      outcome,
      http_status: httpStatus,
    });
    if (Math.random() < 0.02) {
      const before = new Date(Date.now() - PRUNE_AFTER_DAYS * 24 * 60 * 60 * 1000).toISOString();
      void db.from('sms_events').delete().lt('created_at', before);
    }
  } catch {
    // The ledger must never break sign-in.
  }
};

// ---------------------------------------------------------------------------
// Errors the apps can show
// ---------------------------------------------------------------------------

export const smsHttpError = (error: unknown): HTTPException => {
  if (error instanceof SmsError && error.code === 'sms_not_configured') {
    return new HTTPException(503, {
      message: 'Verification codes cannot be sent right now. Please contact support.',
      cause: 'sms_not_configured',
    });
  }
  if (error instanceof SmsError && error.code === 'sms_cap_reached') {
    return new HTTPException(503, {
      message: 'Verification codes are unavailable right now. Please try again later.',
      cause: 'sms_cap_reached',
    });
  }
  return new HTTPException(502, {
    message: 'We could not send the verification code. Try again in a moment.',
    cause: 'sms_send_failed',
  });
};
```

Notes:

- `sms_not_configured` is now an `HTTPException` with a 503, so the app's global `onError` returns it as intended instead of a generic 500 (S7).
- Zavu's reply body is never read or logged. If its documentation shows a message id worth keeping for support, read it from the JSON and store it in `sms_events` later.
- To change provider, replace `postToZavu` only.

---

## 4. Wiring the four sites

### 4.1 Staff: admin dashboard and technicians app (`staff-access.ts`)

Both apps use the same `/staff/*` routes (`surface` is `admin` or `erp`), so one change covers both.

**Imports and exports**

```ts
import { debugAllowed, deliverCode, smsHttpError } from './sms.ts';

export const throttle = async (/* unchanged */) => { /* … */ };   // add `export`
export const clientIp = (c: Context): string => { /* unchanged */ };   // add `export`
```

**Delete** `echoMode()` and `sendSms()` entirely, along with the header comment about `STAFF_SMS_WEBHOOK_URL`. Replace every `echoMode()` with `debugAllowed()`.

**One delivery helper** (replaces the two copies of the message text and their try/catch blocks):

```ts
const deliverOtp = async (
  db: SupabaseClient,
  phone: string,
  recipientName: string | null,
  otp: string,
  purpose: SmsPurpose,
): Promise<void> => {
  if (debugAllowed()) {
    console.log('[staff] otp returned in echo mode');      // local only; the code is not logged
    return;
  }
  try {
    await deliverCode(db, { phone, name: recipientName, code: otp, purpose });
  } catch (error) {
    throw smsHttpError(error);
  }
};
```

**`startChallenge`**: add the recipient's name and use the helper.

```ts
const startChallenge = async (
  db: SupabaseClient,
  purpose: 'signup' | 'login' | 'recover',
  surface: 'admin' | 'erp',
  phone: string,
  codeId: string | null,
  master: boolean,
  payload: Record<string, unknown> | null,
  profileId: string | null = null,
  recipientName: string | null = null,           // NEW: used for "Hey <first name>"
): Promise<ChallengeResponse> => {
  const challengeId = crypto.randomUUID();
  const otp = generateOtp();
  /* …insert the challenge row exactly as today… */

  // `otp` is the variable generated above: the same value that was hashed and stored.
  await deliverOtp(db, phone, recipientName, otp, `staff_${purpose}` as SmsPurpose);

  const response: ChallengeResponse = { /* unchanged */ };
  if (debugAllowed()) response.debugCode = otp;
  return response;
};
```

**The three callers** pass the name they already have:

```ts
// signupStart (payload = { fullName, email, role, passwordHash })
const challenge = await startChallenge(deps.admin, 'signup', surface, phone, codeId, isMaster, payload, null, fullName);

// login: the profile was just loaded
await startChallenge(deps.admin, 'login', surface, profile.phone, null, false, null, profile.id, profile.full_name);

// recoverStart
await startChallenge(deps.admin, 'recover', surface, profile.phone, codeId, isMaster, recoverPayload, profile.id, profile.full_name);
```

**Resend**: the handler must also read the challenge's `payload` and `profile_id` to find the name.

```ts
const { data: challenge } = await deps.admin
  .from('staff_challenges')
  .select('id, purpose, surface, phone, otp_hash, attempts, expires_at, last_sent_at, consumed_at, profile_id, payload')
  .eq('id', challengeId)
  .is('consumed_at', null)
  .maybeSingle();

/* …existing expiry and 60-second checks… */

let recipientName = (challenge.payload as { fullName?: string } | null)?.fullName ?? null;
if (!recipientName && challenge.profile_id) {
  const { data: owner } = await deps.admin.from('profiles').select('full_name').eq('id', challenge.profile_id).maybeSingle();
  recipientName = owner?.full_name ?? null;
}

/* …generate and store the new hash… */
// `newOtp` is the freshly generated value that was just hashed and stored.
await deliverOtp(deps.admin, challenge.phone, recipientName, newOtp, 'staff_resend');
```

**Hardening while you are there.** In both places the challenge row (and, on resend, the new `last_sent_at`) is written before the SMS goes out. If Zavu fails, the person is made to wait 60 seconds for a code that never left. On a send failure, delete the new challenge row, and on resend restore the previous `last_sent_at`.

### 4.2 Client app: sign-in, sign-up, forgot password (`index.ts` → `POST /auth/otp/request`)

**First fix the debug constants** (this closes S3):

```ts
import { debugAllowed, deliverCode, firstNameOf, smsHttpError } from './sms.ts';
import { clientIp, throttle } from './staff-access.ts';

// before
const OTP_DEBUG_RESPONSE = Deno.env.get('OTP_DEBUG') !== 'false' && (... || !Deno.env.get('OTP_SMS_PROVIDER'));
const OTP_DEFAULT_CODE = (Deno.env.get('OTP_DEFAULT_CODE') ?? (OTP_DEBUG_RESPONSE ? '1234' : '')) /* … */;

// after
const OTP_DEBUG_RESPONSE = debugAllowed();
const OTP_DEFAULT_CODE = (OTP_DEBUG_RESPONSE ? (Deno.env.get('OTP_DEFAULT_CODE') ?? '1234') : '')
  .replace(/\D/g, '')
  .slice(0, OTP_CODE_LENGTH);
```

`OTP_SMS_PROVIDER` is no longer read anywhere. The default code now exists only on a local stack, or on staging with `OTP_DEBUG=true` and no Zavu keys.

**Then the route** (this closes S2, S5 and S6):

```ts
app.post('/auth/otp/request', async (c) => {
  const body = (await c.req.json().catch(() => null)) as { phone?: unknown } | null;
  const phone = normalizePhone(body?.phone);
  if (!phone) return fail(c, 400, 'invalid_phone', 'Use a 10-digit number starting with 07.');

  // Limits come BEFORE anything is stored or sent.
  await throttle(admin, 'otp-req-ip', clientIp(c), 20, 60);          // 20 requests per IP per hour
  await throttle(admin, 'otp-req-phone', phone, 10, 24 * 60);        // 10 per number per day

  // Only an active customer account gets a text. Anything else gets the same reply.
  const { data: profile } = await admin
    .from('profiles')
    .select('full_name, role')
    .eq('phone', phone)
    .eq('status', 'active')
    .maybeSingle();
  const recipient = profile?.role === 'customer' ? profile : null;
  if (!recipient && !OTP_DEBUG_RESPONSE) return c.json({ ok: true });

  /* …the existing 60-second "recent code" check, unchanged… */

  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 10 ** OTP_CODE_LENGTH)
    .padStart(OTP_CODE_LENGTH, '0');
  const { data: row, error } = await admin
    .from('phone_otp_codes')
    .insert({
      phone,
      code_hash: await otpHash(phone, code),
      expires_at: new Date(Date.now() + OTP_TTL_MINUTES * 60_000).toISOString(),
    })
    .select('id')
    .single();
  if (error || !row) throw new HTTPException(500, { message: error?.message ?? 'otp_insert', cause: 'otp_insert' });

  if (OTP_DEBUG_RESPONSE) return c.json({ ok: true, debugCode: code });   // local only; NOT logged

  try {
    // `code` is the variable generated above: the same value that was hashed and stored.
    await deliverCode(admin, { phone, name: recipient?.full_name, code, purpose: 'customer_otp' });
  } catch (error) {
    await admin.from('phone_otp_codes').delete().eq('id', row.id);        // no code nobody received
    throw smsHttpError(error);
  }
  return c.json({ ok: true });
});
```

Delete the `console.log('[api] OTP for …')` line. Sign-up needs no special case: `/auth/register` creates the account (with the name) first, and the app then calls `/auth/otp/request`, so the profile and its name already exist.

### 4.3 Client app: add a phone number (`customer-phone.ts` → `POST /me/phone/request`)

The signed-in `profile` is already in hand, so the name needs no lookup.

```ts
import { debugAllowed, deliverCode, smsHttpError } from './sms.ts';
import { clientIp, throttle } from './staff-access.ts';

app.post('/me/phone/request', async (c) => {
  const { profile } = await session(c);
  /* …existing validation: phone format, phone_already_set, phone_in_use, 60-second check… */

  await throttle(admin, 'otp-req-ip', clientIp(c), 20, 60);
  await throttle(admin, 'otp-req-phone', phone, 10, 24 * 60);

  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 10 ** OTP_CODE_LENGTH).padStart(OTP_CODE_LENGTH, '0');
  const { data: row, error: insertError } = await admin
    .from('phone_otp_codes')
    .insert({ phone, code_hash: await otpHash(phone, code), expires_at: /* unchanged */ })
    .select('id')
    .single();
  if (insertError || !row) throw new HTTPException(500, { message: insertError?.message ?? 'otp_insert', cause: 'otp_insert' });

  if (OTP_DEBUG_RESPONSE) return c.json({ ok: true, debugCode: code });

  try {
    await deliverCode(admin, { phone, name: profile.full_name, code, purpose: 'customer_phone' });
  } catch (error) {
    await admin.from('phone_otp_codes').delete().eq('id', row.id);
    throw smsHttpError(error);
  }
  return c.json({ ok: true });
});
```

Delete its `console.log` of the code. Nothing changes in `/me/phone/verify` or in `checkPhoneOtp`; they pick up the corrected `OTP_DEFAULT_CODE` from the constants above.

### 4.4 `sms_events` migration

**New file:** `backend/supabase/migrations/20261207130000_sms_events.sql`

```sql
-- One row per SMS attempt: cost visibility, abuse detection and the daily cap.
-- Never stores a code, a message, or a full phone number.
create table public.sms_events (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  purpose     text not null check (purpose in
                ('customer_otp', 'customer_phone', 'staff_login', 'staff_signup', 'staff_recover', 'staff_resend')),
  phone_last4 text not null check (phone_last4 ~ '^[0-9]{4}$'),
  outcome     text not null check (outcome in ('sent', 'failed', 'cap_reached')),
  http_status integer
);

create index sms_events_created_idx on public.sms_events (created_at desc);

alter table public.sms_events enable row level security;
revoke all on public.sms_events from public, anon, authenticated;
grant select, insert, delete on public.sms_events to service_role;

comment on table public.sms_events is
  'Ledger of SMS attempts sent through Zavu. No codes, no message text, no full numbers.';
```

Useful queries for the person watching costs:

```sql
-- Messages per day and outcome
select date_trunc('day', created_at) as day, outcome, count(*) from public.sms_events group by 1, 2 order by 1 desc;

-- Which flow is spending
select purpose, count(*) from public.sms_events where created_at > now() - interval '7 days' group by 1 order by 2 desc;

-- Spike detection: many sends to the same last four digits
select phone_last4, count(*) from public.sms_events where created_at > now() - interval '1 hour' group by 1 having count(*) > 5;
```

---

## 5. The three apps

The apps do not call Zavu. They call the backend, which now texts the code, so each app needs only small changes: stop showing a code on screen in production, and show the new errors clearly.

### 5.1 Client app (customers)

| File | Change |
|---|---|
| `src/app/otp.tsx` (~line 125) | Show the debug box only in development: `{__DEV__ && debugCode ? (…) : null}` |
| `src/app/add-phone.tsx` (~line 80) | Replace the unconditional `Debug code: {debugCode ?? '—'}` with `{__DEV__ && debugCode ? <Text>Debug code: {debugCode}</Text> : null}` |
| `src/app/login.tsx` (~line 117) and `sign-up.tsx` (~line 88) | Pass the debug param only in development: `...(__DEV__ && otp.debugCode ? { debugCode: otp.debugCode } : {})` |
| `src/lib/api/auth.ts` | Keep `debugCode?: string` in the types (it is still returned on a local stack); update the comment to say it is returned only on a local stack |
| `src/app/forgot-password.tsx`, `login.tsx`, `sign-up.tsx`, `add-phone.tsx` | Show the server's `message` when the request fails with `sms_send_failed` (502) or `sms_not_configured` (503). Confirm each screen's `catch` surfaces the message and not a generic one |
| `src/lib/api/cutover-inventory.ts` (~line 57) | Replace the "No SMS provider yet (D12)" note |

**Copy.** Because the backend now sends a text only to numbers that belong to an account (D-S7), the sign-in screen should not promise a code to every number. Where the verify screen says a code was sent, use neutral wording on the **sign-in and forgot-password** paths:

> Enter the 4-digit code we texted to 0772 ••• 3456. Nothing yet? Check the number, or tap Resend.

The sign-up and add-phone paths always send, so their current copy is fine.

**Autofill.** `code-input.tsx` already sets `textContentType="oneTimeCode"` and `autoComplete="sms-otp"` on the first box. On iOS the keyboard can often offer the code from a message that reads "your Gabfix code is 482913". Android needs the SMS User Consent API, which is not implemented here (see Q8).

### 5.2 Admin dashboard (`admin-web`)

- `src/components/Login.tsx` already shows the on-screen code only when `import.meta.env.DEV` is true. No change needed.
- `src/lib/staff-api.ts`: confirm the request helper surfaces the server `message` for 502 `sms_send_failed` and 503 `sms_not_configured` (the new text is written for the person to read).
- Copy: the verify step should say "We texted a 6-digit code to 0772 ••• 3456" (`phoneMasked` is already in the challenge response).

### 5.3 Technicians app (`erp-app`)

- `src/app/(auth)/verify.tsx` already gates the code behind `__DEV__`. No change needed.
- `src/lib/staff-api.ts`: same error-message check as the dashboard.
- Technicians reach the same `/staff/*` routes with `surface: 'erp'`, so sign-in, sign-up with an invite code, recovery and resend all send through §4.1 with no extra work.

### 5.4 Behaviour the person will notice

| Situation | Customer | Staff (dashboard, technicians) |
|---|---|---|
| Normal | Text arrives: "Hey Amara, your Gabfix code is 4821" | "Hey Amara, your Gabfix code is 482913" |
| Zavu fails or times out | "We could not send the verification code. Try again in a moment." (502) and Resend | same |
| Not configured on a hosted project | "Verification codes cannot be sent right now. Please contact support." (503) | same |
| Daily cap reached | "Verification codes are unavailable right now. Please try again later." (503) | same |
| Too many requests | "Too many tries" (429) | same |
| Number has no customer account (sign-in path) | The screen looks the same; no text arrives | n/a |

---

## 6. Environment and configuration

### 6.1 Variables

| Name | Where | Required | Purpose |
|---|---|---|---|
| `ZAVU_API_KEY` | function secret / `.env.local` | **Production** | Bearer token for Zavu. The only place the key lives |
| `ZAVU_SENDER_ID` | function secret / `.env.local` | **Production** | Sent as the `Zavu-Sender` header |
| `ZAVU_API_URL` | function secret / `.env.local` | No | Overrides `https://api.zavu.dev/v1/messages`. For tests only |
| `SMS_DAILY_CAP` | function secret | No (default 500) | Maximum messages in any 24 hours; `0` disables the cap |
| `OTP_DEBUG` | function secret | Staging only | `true` allows echo on a non-local project, and only while Zavu keys are absent |
| ~~`STAFF_SMS_WEBHOOK_URL`, `STAFF_SMS_WEBHOOK_TOKEN`~~ | | Removed | Replaced by Zavu |
| ~~`OTP_SMS_PROVIDER`~~ | | Removed | No longer read |
| ~~`STAFF_OTP_ECHO`~~ | | Alias for one release | Use `OTP_DEBUG`; remove next release |

### 6.2 Local

`backend/supabase/.env.local` is git-ignored (check `.gitignore` before adding a key).

```bash
# backend/supabase/.env.local
# Leave the two Zavu values OUT to stay in local echo mode (the code appears on screen in dev builds).
# To try real SMS from your machine, add both:
ZAVU_API_KEY=<your Zavu API key>
ZAVU_SENDER_ID=kd7fr16q3xdzh4k38tg2w523h98kqa0f
```

```bash
supabase functions serve api --env-file supabase/.env.local
```

### 6.3 Hosted

```bash
supabase secrets set \
  ZAVU_API_KEY="<production key>" \
  ZAVU_SENDER_ID="kd7fr16q3xdzh4k38tg2w523h98kqa0f" \
  SMS_DAILY_CAP="300"
supabase functions deploy api      # redeploy so the function reads the new secrets
```

Use a **separate Zavu key per environment** so a staging leak cannot send from production, and rotate by creating a new key, setting the secret, redeploying, then revoking the old key.

### 6.4 Per environment

| Environment | Zavu keys | Behaviour |
|---|---|---|
| Local | none (default) | Echo; customer default code `1234`; tests run as they do today |
| Staging | none, with `OTP_DEBUG=true` | Echo, for tests and demos. Or a staging Zavu key and a test phone you control |
| Production | **both set**, `OTP_DEBUG` unset | Real SMS only. No echo, no default code |

### 6.5 What to confirm in Zavu's own documentation or dashboard

This document knows only the request you supplied. Before go-live confirm:

- How the sender behind `Zavu-Sender` is registered and approved for sending to Uganda, and whether it differs per environment.
- Delivery to the Ugandan networks you serve, per-message pricing and any monthly minimum.
- Rate limits and the reply format (does it return a message id worth storing in `sms_events`?).
- Whether delivery receipts are available. They are not needed for this work.
- Whether outbound calls need an IP allowlist. Supabase edge functions do not have a fixed egress address, so an allowlist would not work.

---

## 7. Security

| # | Threat | Control |
|---|---|---|
| T-S1 | **Code returned to the caller in production** (S2) | `debugAllowed()` is the only gate and it is false whenever Zavu keys exist; the customer route no longer returns the code unless it is true |
| T-S2 | **Default code `1234` works for anyone** (S3) | Default code exists only when `debugAllowed()` is true; never on a project with Zavu keys |
| T-S3 | **SMS pumping:** an attacker requests codes for many numbers to run up the bill | Texts go only to existing customer accounts; 20 requests per IP per hour; 10 per number per day; the daily cap; the `sms_events` ledger to spot spikes |
| T-S4 | **Account enumeration** through the request route | Identical `{ ok: true }` whether or not the number has an account (D-S7) |
| T-S5 | **Key leak** | Key only in function secrets and the git-ignored `.env.local`; no app holds it; separate key per environment; rotation steps in §6.3. CI check that no bundle contains `ZAVU` (T-SMS-12) |
| T-S6 | **Code in logs** | No code, text, full number or reply body is logged; the three `console.log` lines that printed codes are removed; only HTTP status and error names are logged |
| T-S7 | **Wrong person receives a code** | Sent only to the number registered on the profile (`profiles.phone`), which is changed only by the verified add-phone flow or by staff process |
| T-S8 | **SIM swap or SMS interception** | Inherent to SMS. Staff sign-in also needs the password; codes expire in 10 minutes, lock after 5 attempts, and are single use |
| T-S9 | **Zavu outage blocks staff sign-in** | See below |
| T-S10 | A slow provider hangs sign-in | 8-second timeout; no retry; clear 502 |

**Zavu outage.** Staff sign-in, sign-up and recovery all need the text, so an outage locks staff out, including owners. Mitigations: watch the failure rate in `sms_events` (an alert when `failed` exceeds a threshold over 15 minutes), keep a second provider ready behind `postToZavu()` (the single seam), and decide whether a staff-only email fallback is acceptable (Q3). Customers can still sign in with email and password.

---

## 8. Tests

### 8.1 Pure functions (`deno test`, no server needed)

`backend/supabase/functions/api/sms_test.ts`:

```ts
import { assertEquals } from 'jsr:@std/assert';
import { firstNameOf, toE164, verificationText } from './sms.ts';

Deno.test('first name', () => {
  assertEquals(firstNameOf('Amara Nakato'), 'Amara');
  assertEquals(firstNameOf('  john   okello '), 'John');
  assertEquals(firstNameOf("D'Souza Mary"), "D'Souza");
  assertEquals(firstNameOf('Anne-Marie Kato'), 'Anne-Marie');
  assertEquals(firstNameOf(''), 'there');
  assertEquals(firstNameOf(null), 'there');
  assertEquals(firstNameOf('😀😀'), 'there');
  assertEquals(firstNameOf('A'.repeat(40)).length, 20);
});

Deno.test('phone and text', () => {
  assertEquals(toE164('0779740511'), '+256779740511');
  assertEquals(verificationText('Amara', '482913'), 'Hey Amara, your Gabfix code is 482913');
});

Deno.test('longest message stays within one SMS', () => {
  assertEquals(verificationText('A'.repeat(20), '482913').length <= 70, true);
});
```

### 8.2 Against a stub of Zavu (integration)

Run the function with `ZAVU_API_KEY=test-key`, `ZAVU_SENDER_ID=test-sender` and `ZAVU_API_URL` pointing to a stub, the same way T-SEC-1 swaps the webhook today. From inside the local Supabase container the host is `host.docker.internal`.

```js
// backend/tests/helpers/zavu-stub.mjs
import http from 'node:http';

export async function startZavuStub(initialStatus = 202) {
  let status = initialStatus;
  const calls = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => (raw += d));
    req.on('end', () => {
      calls.push({ method: req.method, headers: req.headers, body: raw ? JSON.parse(raw) : {} });
      res.statusCode = status;
      res.setHeader('content-type', 'application/json');
      res.end('{}');
    });
  });
  await new Promise((r) => server.listen(0, '0.0.0.0', r));
  const port = server.address().port;
  return {
    calls,
    url: `http://host.docker.internal:${port}/v1/messages`,
    setStatus: (s) => { status = s; },
    close: () => new Promise((r) => server.close(r)),
  };
}
```

| ID | Case | Expect |
|---|---|---|
| T-SMS-1 | Customer `/auth/otp/request` for an existing customer | Exactly one stub call: `POST`, headers `Content-Type: application/json`, `Authorization: Bearer test-key`, `Zavu-Sender: test-sender`; body `{ to: "+2567…", channel: "sms_oneway", text: "Hey <First>, your Gabfix code is <4 digits>" }`; response is `{ ok: true }` with **no `debugCode`** |
| T-SMS-2 | The code in the text signs the customer in at `/auth/otp/verify` | Session returned |
| T-SMS-3 | Default code `1234` with keys set | `invalid_code` (S3 regression) |
| T-SMS-4 | Unknown phone, then a staff phone, with keys set | `{ ok: true }`, **no stub call**, no row in `phone_otp_codes` |
| T-SMS-5 | `/me/phone/request` for a signed-in customer | One stub call with the customer's first name; no `debugCode` |
| T-SMS-6 | Staff login, sign-up (invite code), recovery and resend, on both `admin` and `erp` surfaces | One stub call each, six-digit code, correct first name, no `debugCode` in any response |
| T-SMS-7 | Stub returns 500 | Customer and staff both get 502 `sms_send_failed`; the new `phone_otp_codes` row is gone; `sms_events` shows `failed` |
| T-SMS-8 | Stub never answers | The request ends with 502 in about 8 seconds, not a hang |
| T-SMS-9 | 21 requests from one IP in an hour; 11 for one number in a day | 429 on the 21st and the 11th; the stub saw no more than the allowed calls |
| T-SMS-10 | `SMS_DAILY_CAP=3`, request four codes | Fourth gets 503 `sms_cap_reached`, no stub call, `sms_events` shows `cap_reached` |
| T-SMS-11 | Hosted-style start (SUPABASE_URL with a dot, no Zavu keys, no `OTP_DEBUG`) | Customer request and staff login return 503 `sms_not_configured`, **never** a `debugCode` (S2, S7) |
| T-SMS-12 | Function output and logs while running T-SMS-1 to 7 | No log line contains a code, the message text or a full phone number |
| T-SMS-13 | Build outputs: `admin-web/dist`, the client and technicians app bundles | `grep -ri zavu` finds nothing |

The existing suites keep passing unchanged on a local stack because Zavu is not configured there. Update T-SEC-1 in `Auth_Test_Plan.md` to use the stub and keys instead of `STAFF_SMS_WEBHOOK_URL`.

### 8.3 Manual, with a real phone

| ID | Check |
|---|---|
| T-MAN-SMS-1 | Client app: sign up, receive the text with your own first name, enter the code |
| T-MAN-SMS-2 | Client app: sign in with a code; forgot password with a code; add a phone number |
| T-MAN-SMS-3 | Admin dashboard: sign in, then "Send a new code" |
| T-MAN-SMS-4 | Technicians app: sign in and sign up with an invite code |
| T-MAN-SMS-5 | Confirm in each case that the app never shows the code on screen and the network response has no `debugCode` |

---

## 9. Rollout

**Step 0, if production already has customers.** Do this today, before anything else. It closes S2 and S3 with two small changes, and customers will use email and password sign-in until SMS is live:

1. Set `OTP_DEBUG=false` on the hosted function (this turns off the default code).
2. In `/auth/otp/request`, change `return c.json({ ok: true, debugCode: code })` to return `debugCode` only when `OTP_DEBUG_RESPONSE` is true, and remove the `console.log` that prints the code.

| # | Step | Check | Way back |
|---|---|---|---|
| 1 | Get the Zavu key and sender. Smoke-test from your terminal (below) | You receive the text on your own phone | n/a |
| 2 | Apply `20261207130000_sms_events.sql` | Table exists, no grants for `anon` or `authenticated` | Drop the table; the code ignores a ledger error |
| 3 | Deploy `sms.ts` and the four wiring changes to **staging** with a staging key or `OTP_DEBUG=true` | T-SMS-1 to 13 pass | Redeploy the previous version |
| 4 | Real-phone checks T-MAN-SMS-1 to 5 on staging | All pass | n/a |
| 5 | Set the production secrets, deploy the function | `supabase functions logs`: no `unhandled`, no `OTP for` lines | Unset the keys (the project then fails closed with 503, never echo) |
| 6 | Release the client app with the `__DEV__` gating; the dashboard and technicians apps need only the copy and error checks | New builds show no debug text | Old builds are harmless: they only show a code when the server returns one, and the server no longer does |
| 7 | Watch `sms_events` for a week: sends, failures, spikes | Failure rate low; no single `phone_last4` repeating | Lower `SMS_DAILY_CAP` |
| 8 | Update the documents (§10) | Docs merged | n/a |

The terminal smoke test (the key comes from your shell, never from a file you commit):

```bash
export ZAVU_API_KEY='<key>'
export ZAVU_SENDER_ID='kd7fr16q3xdzh4k38tg2w523h98kqa0f'
curl -sS -o /dev/null -w '%{http_code}\n' https://api.zavu.dev/v1/messages \
  -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $ZAVU_API_KEY" \
  -H "Zavu-Sender: $ZAVU_SENDER_ID" \
  -d '{"to":"+256XXXXXXXXX","channel":"sms_oneway","text":"Hey Test, your Gabfix code is 123456"}'
```

Order against `Auth 2.md`: the first owner on a hosted project cannot register until SMS works (§7 of that document, option A). This document is that option, so do this first.

---

## 10. Documents to update

| Document | Change |
|---|---|
| `Auth/Auth_Operations_Runbook.md` | §1: replace `STAFF_SMS_WEBHOOK_URL`, `STAFF_SMS_WEBHOOK_TOKEN` with the variables in §6.1, and the behaviour matrix with §2.3. §4 "SMS webhook contract": replace with the Zavu request in §0 of this document. §2: the environment table. §3: add the Zavu secrets step |
| `Auth/Auth.md` | O1 (which SMS provider): closed, Zavu |
| `Auth/Auth_Security.md` | T19 (echo off when SMS is configured): now `debugAllowed()`. Add T-S1 to T-S10 |
| `Auth/Auth_Test_Plan.md` | T-SEC-1: use the Zavu stub (§8.2) |
| `Auth/Auth_Implementation_Guide.md` | The `sendSms()` description becomes `deliverCode()` in `sms.ts` |
| `Google_Doc.md` (~line 117), `Auth_Google_Client.md` (~line 105) | Replace "set `OTP_SMS_PROVIDER` / `OTP_DEBUG=false`" with "configure the Zavu keys (see `SMS.md`)" |
| `Auth 2.md` §7 | Option A now points to this document |
| `client-app/src/lib/api/cutover-inventory.ts` | The "No SMS provider yet (D12)" note |

---

## 11. Acceptance checklist

- [ ] Every code generated in the backend is sent by SMS through `sms.ts`, with the text `Hey <first name>, your Gabfix code is <code>`.
- [ ] The request matches the supplied one: `POST`, the three headers, `to` in `+256…` form, `channel: "sms_oneway"`.
- [ ] `ZAVU_API_KEY` and `ZAVU_SENDER_ID` are read from the environment; neither appears in code, in git or in any app bundle.
- [ ] With Zavu keys set, no response contains `debugCode` and the default code `1234` is rejected.
- [ ] A hosted project without keys returns 503 `sms_not_configured` and never echoes a code.
- [ ] No log line contains a code, a message or a full phone number; the three code-printing `console.log` lines are gone.
- [ ] Customer requests for numbers without a customer account send nothing and return the same reply.
- [ ] Limits and the daily cap work, and `sms_events` records every attempt without codes.
- [ ] The client app no longer shows a debug code in a release build; `add-phone.tsx` no longer prints `Debug code: —`.
- [ ] Sign-in, sign-up, recovery and resend work in the dashboard and the technicians app by SMS.
- [ ] All T-SMS tests pass alongside the existing suites; the documents in §10 are updated.

---

## 12. Open questions

| # | Question | Default used |
|---|---|---|
| Q1 | Zavu's reply format: is there a message id and delivery status worth storing? | Only the HTTP status is used |
| Q2 | Is the supplied `Zavu-Sender` id registered for Uganda, and is there one per environment? | One id used for all, set per environment through the secret |
| Q3 | If Zavu is down, how do staff sign in? A second provider, or an email fallback for staff only? | Neither built; the seam is ready (§7) |
| Q4 | Should the text mention expiry, or "never share this code"? | Your exact format, nothing added |
| Q5 | Move customer codes from 4 to 6 digits? | Not changed. Four digits with 5 attempts is thin for sign-in; changing `OTP_CODE_LENGTH` and the client code input to 6 is recommended |
| Q6 | What monthly SMS budget, and so what `SMS_DAILY_CAP`? | 500 per day as a placeholder |
| Q7 | Numbers outside Uganda? | Not supported; the apps accept only `07XXXXXXXX` |
| Q8 | Android auto-read of the code (SMS User Consent API)? | Not built; iOS autofill is already enabled |

---

## Appendix A: files touched

| Area | Files |
|---|---|
| Backend, new | `functions/api/sms.ts`, `functions/api/sms_test.ts`, `migrations/20261207130000_sms_events.sql` |
| Backend, changed | `functions/api/staff-access.ts` (remove `echoMode` and `sendSms`, add `deliverOtp`, name parameter, export `throttle` and `clientIp`, resend), `functions/api/index.ts` (debug constants, `/auth/otp/request`), `functions/api/customer-phone.ts` (`/me/phone/request`) |
| Tests | new `backend/tests/helpers/zavu-stub.mjs`, SMS integration tests; T-SEC-1 updated |
| Client app | `otp.tsx`, `add-phone.tsx`, `login.tsx`, `sign-up.tsx`, `lib/api/auth.ts` (comment), `lib/api/cutover-inventory.ts`, error display on the four request screens |
| Admin dashboard | `staff-api.ts` and `Login.tsx` copy and error check only |
| Technicians app | `staff-api.ts` and `verify.tsx` copy and error check only |
| Configuration | `backend/supabase/.env.local` (local), function secrets (hosted) |
| Docs | the list in §10 |
