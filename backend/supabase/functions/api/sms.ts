// backend/supabase/functions/api/sms.ts
//
// STUB MODE (local workflow, restored on request): no SMS is ever sent. Every
// caller routes through deliverCode()/sendNotice() below, which are no-ops, and
// debugAllowed() is always true, so each OTP response echoes `debugCode` and
// the verify screens display it. The real Zavu implementation is preserved
// commented out further down (postToZavuReal, capReached, record) — restore it
// by uncommenting those, making smsConfigured() read the ZAVU_* secrets again,
// and making debugAllowed() return false when Zavu is configured. Until then
// ZAVU_API_KEY / ZAVU_SENDER_ID in any env file are ignored and no call is made
// to the SMS API.
//
// The only place that talked to Zavu. Used by the customer OTP routes (index.ts,
// customer-phone.ts) and the staff OTP flow (staff-access.ts).
//
// Secrets (function secrets on a hosted project, backend/supabase/.env.local locally;
// never in code, never in an app):
//   ZAVU_API_KEY    bearer token for the Zavu API
//   ZAVU_SENDER_ID  value of the Zavu-Sender header
//   ZAVU_API_URL    optional; defaults to the live endpoint. Tests point it at a local stub.
//   SMS_DAILY_CAP   optional; max messages in any 24 hours (default 500, 0 = no cap)
//   OTP_DEBUG       optional; "true" allows local-style echo on a non-local project (staging only)
//   STAFF_OTP_ECHO  optional alias for OTP_DEBUG for one release (then removed)

import { HTTPException } from 'npm:hono@4/http-exception';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

const ZAVU_DEFAULT_URL = 'https://api.zavu.dev/v1/messages';
const SEND_TIMEOUT_MS = 8_000;
const PRUNE_AFTER_DAYS = 90;

export type SmsPurpose =
  | 'customer_otp'
  | 'customer_phone'
  | 'staff_login'
  | 'staff_signup'
  | 'staff_recover'
  | 'staff_resend'
  | 'customer_phone_verify'
  | 'customer_phone_change'
  | 'customer_recover'
  | 'customer_security_notice'
  | 'staff_phone_setup';

export class SmsError extends Error {
  constructor(readonly code: 'sms_not_configured' | 'sms_send_failed' | 'sms_cap_reached') {
    super(code);
    this.name = 'SmsError';
  }
}

export const smsConfigured = (): boolean =>
  // STUB: real SMS disabled; Zavu keys are ignored while the display stub is on.
  false;
  // Real: Boolean(Deno.env.get('ZAVU_API_KEY')) && Boolean(Deno.env.get('ZAVU_SENDER_ID'));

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

export const debugAllowed = (): boolean =>
  // STUB MODE: always echo the code to the verify screen (local workflow).
  // Real gating, restored with the Zavu code below:
  //   if (smsConfigured()) return false;
  //   if (isLocalStack()) return true;
  //   return Deno.env.get('OTP_DEBUG') === 'true' || Deno.env.get('STAFF_OTP_ECHO') === 'true';
  true;

/** A default code (e.g. 1234) is only honoured in debug mode. */
export const defaultOtpCode = (length: number): string => {
  if (!debugAllowed()) return '';
  return (Deno.env.get('OTP_DEFAULT_CODE') ?? '').replace(/\D/g, '').slice(0, length);
};

export const firstNameOf = (fullName: string | null | undefined): string => {
  const first = (fullName ?? '').trim().split(/\s+/)[0] ?? '';
  const cleaned = first.normalize('NFC').replace(/[^\p{L}'-]/gu, '').slice(0, 20);
  if (!cleaned) return 'there';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
};

export const toE164 = (phone: string): string => {
  if (!/^07\d{8}$/.test(phone)) throw new Error('invalid_phone');
  return `+256${phone.slice(1)}`;
};

export const verificationText = (firstName: string, code: string): string =>
  `Hey ${firstName}, your Gabfix code is ${code}`;

// --- Real SMS API call: DISABLED while the display stub is on (do not call) ---
/*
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
  void res.body?.cancel();
  return res.status;
};
*/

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

// Kept compiling for the restore; unused while the stub is on.
void capReached;
void record;

export async function sendNotice(
  _db: SupabaseClient,
  input: { phone: string; name: string | null | undefined; text: string; purpose: SmsPurpose },
): Promise<void> {
  // STUB: security notices are not sent while the display stub is on.
  console.log(`[sms stub] notice not sent purpose=${input.purpose} last4=${input.phone.slice(-4)}`);
  /* Real send (restore with postToZavu above):
  if (!smsConfigured()) {
    if (debugAllowed()) return;
    throw new SmsError('sms_not_configured');
  }
  let status: number | null = null;
  try {
    status = await postToZavu(toE164(input.phone), input.text);
  } catch (error) {
    console.error('[sms] zavu request failed', error instanceof Error ? error.name : 'unknown');
    await record(_db, { phone: input.phone, purpose: input.purpose }, 'failed', null);
    throw new SmsError('sms_send_failed');
  }
  await record(
    _db,
    { phone: input.phone, purpose: input.purpose },
    status >= 200 && status < 300 ? 'sent' : 'failed',
    status,
  );
  if (status < 200 || status >= 300) throw new SmsError('sms_send_failed');
  */
}

export async function deliverCode(
  _db: SupabaseClient,
  input: { phone: string; name: string | null | undefined; code: string; purpose: SmsPurpose },
): Promise<void> {
  // STUB: no SMS is sent. Callers display the code via debugCode because
  // debugAllowed() is true above, so this is only reached on paths that do not
  // short-circuit on it. The code is logged for the local workflow only.
  console.log(
    `[sms stub] code not sent purpose=${input.purpose} last4=${input.phone.slice(-4)} code=${input.code}`,
  );
  /* Real send (restore with postToZavu above):
  if (!smsConfigured()) {
    if (debugAllowed()) return;
    throw new SmsError('sms_not_configured');
  }
  if (await capReached(_db)) {
    console.error('[sms] daily cap reached');
    await record(_db, input, 'cap_reached', null);
    throw new SmsError('sms_cap_reached');
  }
  let status: number | null = null;
  try {
    status = await postToZavu(toE164(input.phone), verificationText(firstNameOf(input.name), input.code));
  } catch (error) {
    console.error('[sms] zavu request failed', error instanceof Error ? error.name : 'unknown');
    await record(_db, input, 'failed', null);
    throw new SmsError('sms_send_failed');
  }
  if (status < 200 || status >= 300) {
    console.error('[sms] zavu returned', status);
    await record(_db, input, 'failed', status);
    throw new SmsError('sms_send_failed');
  }
  await record(_db, input, 'sent', status);
  */
}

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