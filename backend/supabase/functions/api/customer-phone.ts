// Customer phone-number endpoints: verify the account number, prove it before a
// change, and recover a forgotten password by SMS.
//
// Installed from index.ts right after the /auth/refresh route (before registerStaffRoutes).
//
// Rules (see "Number verfication.md"):
//   * profiles.phone_verified_at is the source of truth. null = unverified.
//   * A number only becomes the account number once a code sent to it comes back.
//   * Every code records the purpose (and profile) it was issued for, and only
//     works for that purpose.
//   * Recovery codes only ever go to a verified number.
//   * Payment numbers (saved_wallet_numbers) are never read here.

export type CustomerProfile = {
  id: string;
  full_name: string;
  phone: string | null;
  phone_verified_at?: string | null;
  role: string;
  status: string;
  auth_user_id: string;
};

export type CustomerPhoneDeps = {
  admin: ReturnType<typeof createClient>;
  anonAuth: () => ReturnType<typeof createClient>;
  session: (c: import('npm:hono@4').Context) => Promise<{
    db: ReturnType<typeof createClient>;
    profile: CustomerProfile;
    userId: string;
  }>;
  fail: (
    c: import('npm:hono@4').Context,
    status: number,
    code: string,
    message: string,
  ) => import('npm:hono@4').Response;
  normalizePhone: (value: unknown) => string;
  otpHash: (purpose: OtpPurpose, phone: string, code: string) => Promise<string>;
  tokenHash: (raw: string) => Promise<string>;
  recordPhoneEvent: (
    profileId: string,
    event: 'verified' | 'changed' | 'cleared' | 'recovery_requested' | 'recovery_completed',
    phone: string | null,
  ) => Promise<void>;
  OTP_TTL_MINUTES: number;
  OTP_MAX_ATTEMPTS: number;
  OTP_RESEND_SECONDS: number;
  OTP_CODE_LENGTH: number;
  OTP_DEFAULT_CODE: string;
  OTP_DEBUG_RESPONSE: boolean;
  authProfile: (authUserId: string) => Promise<CustomerProfile | null>;
  authSession: (
    session: { access_token: string; refresh_token: string; user: { email?: string | null } },
    profile: CustomerProfile,
  ) => unknown;
};

import { HTTPException } from 'npm:hono@4/http-exception';
import { deliverCode, sendNotice, smsHttpError } from './sms.ts';
import { clientIp, throttle } from './staff-access.ts';

type OtpPurpose = 'login' | 'verify_phone' | 'change_phone_proof' | 'recover';
type SmsPurpose =
  | 'customer_otp'
  | 'customer_phone'
  | 'customer_phone_verify'
  | 'customer_phone_change'
  | 'customer_recover'
  | 'customer_security_notice';

const SMS_FOR_PURPOSE: Record<OtpPurpose, SmsPurpose> = {
  login: 'customer_otp',
  verify_phone: 'customer_phone_verify',
  change_phone_proof: 'customer_phone_change',
  recover: 'customer_recover',
};

const TICKET_TTL_MINUTES = 10;

export default function customerPhoneRoutes(
  app: import('npm:hono@4').Hono,
  deps: CustomerPhoneDeps,
) {
  const {
    admin,
    session,
    fail,
    normalizePhone,
    otpHash,
    tokenHash,
    recordPhoneEvent,
    OTP_TTL_MINUTES,
    OTP_MAX_ATTEMPTS,
    OTP_RESEND_SECONDS,
    OTP_CODE_LENGTH,
    OTP_DEFAULT_CODE,
    OTP_DEBUG_RESPONSE,
  } = deps;

  // ---------------------------------------------------------------------------
  // Shared OTP helpers (purpose-bound)
  // ---------------------------------------------------------------------------

  const generateCode = (): string => {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return String(buf[0] % 10 ** OTP_CODE_LENGTH).padStart(OTP_CODE_LENGTH, '0');
  };

  const smsPayload = () => ({
    otpLength: OTP_CODE_LENGTH,
    resendAfterSeconds: OTP_RESEND_SECONDS,
  });

  /**
   * Issue one live code for (phone, purpose): retire older unconsumed rows, insert
   * the new hash, then send the SMS. A failed send removes the row so the next
   * request starts clean.
   */
  const issueOtp = async (input: {
    phone: string;
    purpose: OtpPurpose;
    profileId: string | null;
    name: string | null;
  }): Promise<{ ok: true; debugCode?: string } | { error: 'otp_throttled' }> => {
    const since = new Date(Date.now() - OTP_RESEND_SECONDS * 1000).toISOString();
    const { data: recent } = await admin
      .from('phone_otp_codes')
      .select('id')
      .eq('phone', input.phone)
      .eq('purpose', input.purpose)
      .is('consumed_at', null)
      .gte('created_at', since)
      .limit(1)
      .maybeSingle();
    if (recent) return { error: 'otp_throttled' };

    await admin
      .from('phone_otp_codes')
      .update({ consumed_at: new Date().toISOString() })
      .eq('phone', input.phone)
      .eq('purpose', input.purpose)
      .is('consumed_at', null);

    const code = generateCode();
    const { data: row, error } = await admin
      .from('phone_otp_codes')
      .insert({
        phone: input.phone,
        purpose: input.purpose,
        profile_id: input.profileId,
        code_hash: await otpHash(input.purpose, input.phone, code),
        expires_at: new Date(Date.now() + OTP_TTL_MINUTES * 60_000).toISOString(),
      })
      .select('id')
      .single();
    if (error || !row) {
      throw new HTTPException(500, { message: error?.message ?? 'otp_insert', cause: 'otp_insert' });
    }

    if (OTP_DEBUG_RESPONSE) return { ok: true, debugCode: code };

    try {
      await deliverCode(admin, {
        phone: input.phone,
        name: input.name,
        code,
        purpose: SMS_FOR_PURPOSE[input.purpose],
      });
    } catch (sendError) {
      await admin.from('phone_otp_codes').delete().eq('id', row.id);
      throw smsHttpError(sendError);
    }
    return { ok: true };
  };

  /** Check a code for one purpose (and profile, when given) and return its row id. */
  const checkOtp = async (
    phone: string,
    purpose: OtpPurpose,
    code: string,
    profileId: string | null,
  ): Promise<{ valid: true; id: string } | { error: string; code: string }> => {
    let query = admin
      .from('phone_otp_codes')
      .select('id, code_hash, attempts, expires_at')
      .eq('phone', phone)
      .eq('purpose', purpose)
      .is('consumed_at', null)
      .order('created_at', { ascending: false })
      .limit(1);
    if (profileId) query = query.eq('profile_id', profileId);

    const { data: row } = await query.maybeSingle();
    if (!row) {
      return { error: "That code isn't right. Check the SMS and try again.", code: 'invalid_code' };
    }
    if (new Date(row.expires_at).getTime() < Date.now()) {
      await admin
        .from('phone_otp_codes')
        .update({ consumed_at: new Date().toISOString() })
        .eq('id', row.id);
      return { error: 'That code has expired. Ask for a new one.', code: 'code_expired' };
    }
    if (row.attempts >= OTP_MAX_ATTEMPTS) {
      return { error: 'Too many tries. Ask for a new code.', code: 'too_many_attempts' };
    }

    const matchesDefault = OTP_DEFAULT_CODE.length === OTP_CODE_LENGTH && code === OTP_DEFAULT_CODE;
    if (!matchesDefault && (await otpHash(purpose, phone, code)) !== row.code_hash) {
      await admin
        .from('phone_otp_codes')
        .update({ attempts: row.attempts + 1 })
        .eq('id', row.id);
      return { error: "That code isn't right. Check the SMS and try again.", code: 'invalid_code' };
    }
    return { valid: true, id: row.id };
  };

  const consumeOtp = async (id: string) => {
    await admin
      .from('phone_otp_codes')
      .update({ consumed_at: new Date().toISOString() })
      .eq('id', id);
  };

  const createTicket = async (
    profileId: string,
    kind: 'password_reset' | 'phone_change',
  ): Promise<string> => {
    const raw = `${crypto.randomUUID()}${crypto.randomUUID().replace(/-/g, '')}`;
    const { error } = await admin.from('auth_tickets').insert({
      profile_id: profileId,
      kind,
      token_hash: await tokenHash(raw),
      expires_at: new Date(Date.now() + TICKET_TTL_MINUTES * 60_000).toISOString(),
    });
    if (error) throw new HTTPException(500, { message: error.message, cause: 'ticket_write' });
    return raw;
  };

  /** Returns the ticket row when the raw token is live, single-use and of this kind. */
  const readTicket = async (raw: string, kind: 'password_reset' | 'phone_change') => {
    if (!raw) return null;
    const { data } = await admin
      .from('auth_tickets')
      .select('id, profile_id, expires_at, consumed_at, kind')
      .eq('token_hash', await tokenHash(raw))
      .eq('kind', kind)
      .is('consumed_at', null)
      .maybeSingle();
    if (!data) return null;
    if (new Date(data.expires_at).getTime() < Date.now()) return null;
    return data;
  };

  const consumeTicket = async (id: string) => {
    await admin
      .from('auth_tickets')
      .update({ consumed_at: new Date().toISOString() })
      .eq('id', id);
  };

  /** Another account already proved this number. */
  const verifiedHolder = async (phone: string) => {
    const { data } = await admin
      .from('profiles')
      .select('id')
      .eq('phone', phone)
      .not('phone_verified_at', 'is', null)
      .maybeSingle();
    return data ?? null;
  };

  const phoneInUse = (c: import('npm:hono@4').Context) =>
    fail(
      c,
      409,
      'phone_in_use',
      'That phone is already on another Gabfix account. Sign in with it instead.',
    );

  // ---------------------------------------------------------------------------
  // POST /me/phone/request — send a code to verify a number
  // ---------------------------------------------------------------------------

  app.post('/me/phone/request', async (c) => {
    const { profile } = await session(c);
    const body = (await c.req.json().catch(() => null)) as
      | { phone?: unknown; proofToken?: unknown }
      | null;
    const phone = normalizePhone(body?.phone);
    const proofToken = typeof body?.proofToken === 'string' ? body.proofToken : '';

    if (!phone) return fail(c, 400, 'invalid_phone', 'Use a 10-digit number starting with 07.');

    const alreadyVerified = Boolean(profile.phone_verified_at);
    if (alreadyVerified && phone === profile.phone) {
      return fail(c, 409, 'already_verified', 'This number is already verified.');
    }
    // Changing a verified number needs proof that the caller still holds it.
    let proofTicket: Awaited<ReturnType<typeof readTicket>> = null;
    if (alreadyVerified && phone !== profile.phone) {
      proofTicket = await readTicket(proofToken, 'phone_change');
      if (!proofTicket || proofTicket.profile_id !== profile.id) {
        return fail(c, 403, 'proof_required', 'Confirm your current number first.');
      }
    }

    const holder = await verifiedHolder(phone);
    if (holder && holder.id !== profile.id) return phoneInUse(c);

    // Limits come before anything is stored or sent.
    try {
      await throttle(admin, 'otp-req-ip', clientIp(c), 20, 60);
      await throttle(admin, 'otp-req-phone', phone, 10, 24 * 60);
      await throttle(admin, 'otp-req-profile', profile.id, 5, 60);
    } catch (error) {
      if (error instanceof HTTPException && error.status === 429) {
        return fail(c, 429, 'too_many_attempts', 'Too many tries. Wait a little and try again.');
      }
      throw error;
    }

    const issued = await issueOtp({
      phone,
      purpose: 'verify_phone',
      profileId: profile.id,
      name: profile.full_name,
    });
    if ('error' in issued) {
      return fail(c, 429, 'otp_throttled', 'Wait a moment before asking for another code.');
    }
    return c.json({ ...issued, ...smsPayload() });
  });

  // ---------------------------------------------------------------------------
  // POST /me/phone/verify — the code proves the number, so it becomes the account number
  // ---------------------------------------------------------------------------

  app.post('/me/phone/verify', async (c) => {
    const { profile } = await session(c);
    const body = (await c.req.json().catch(() => null)) as
      | { phone?: unknown; code?: unknown; proofToken?: unknown }
      | null;
    const phone = normalizePhone(body?.phone);
    const code = String(body?.code ?? '').replace(/\D/g, '');
    const proofToken = typeof body?.proofToken === 'string' ? body.proofToken : '';

    if (!phone || code.length !== OTP_CODE_LENGTH) {
      return fail(c, 400, 'invalid_code', "That code isn't right. Check the SMS and try again.");
    }

    const alreadyVerified = Boolean(profile.phone_verified_at);
    if (alreadyVerified && phone === profile.phone) {
      return fail(c, 409, 'already_verified', 'This number is already verified.');
    }
    let proofTicket: Awaited<ReturnType<typeof readTicket>> = null;
    if (alreadyVerified && phone !== profile.phone) {
      proofTicket = await readTicket(proofToken, 'phone_change');
      if (!proofTicket || proofTicket.profile_id !== profile.id) {
        return fail(c, 403, 'proof_required', 'Confirm your current number first.');
      }
    }

    const check = await checkOtp(phone, 'verify_phone', code, profile.id);
    if ('error' in check) {
      return fail(c, check.code === 'too_many_attempts' ? 429 : 400, check.code, check.error);
    }

    // Re-check the state: it may have moved since the request was sent.
    const holder = await verifiedHolder(phone);
    if (holder && holder.id !== profile.id) return phoneInUse(c);

    const oldPhone = alreadyVerified ? profile.phone : null;
    const { error: claimError } = await admin.rpc('claim_verified_phone', {
      p_profile: profile.id,
      p_phone: phone,
    });
    if (claimError) {
      if (claimError.code === '23505') return phoneInUse(c);
      throw new HTTPException(500, { message: claimError.message, cause: 'phone_claim' });
    }

    await consumeOtp(check.id);
    if (proofTicket) await consumeTicket(proofTicket.id);
    await recordPhoneEvent(profile.id, oldPhone ? 'changed' : 'verified', phone);

    // The number that lost the account is told, so a hijack is visible.
    if (oldPhone) {
      try {
        await sendNotice(admin, {
          phone: oldPhone,
          name: profile.full_name,
          text: `Your Gabfix number was changed. If this wasn't you, contact support.`,
          purpose: 'customer_security_notice',
        });
      } catch (noticeError) {
        console.error('[phone] change notice failed', noticeError instanceof Error ? noticeError.name : 'unknown');
      }
    }

    return c.json({ ok: true, phone, phoneVerified: true });
  });

  // ---------------------------------------------------------------------------
  // Changing a verified number: prove the current one first
  // ---------------------------------------------------------------------------

  app.post('/me/phone/proof/request', async (c) => {
    const { profile } = await session(c);
    if (!profile.phone_verified_at || !profile.phone) {
      return fail(c, 409, 'phone_unverified', 'Verify a number before changing it.');
    }
    try {
      await throttle(admin, 'otp-req-ip', clientIp(c), 20, 60);
      await throttle(admin, 'otp-req-profile', profile.id, 5, 60);
    } catch (error) {
      if (error instanceof HTTPException && error.status === 429) {
        return fail(c, 429, 'too_many_attempts', 'Too many tries. Wait a little and try again.');
      }
      throw error;
    }
    const issued = await issueOtp({
      phone: profile.phone,
      purpose: 'change_phone_proof',
      profileId: profile.id,
      name: profile.full_name,
    });
    if ('error' in issued) {
      return fail(c, 429, 'otp_throttled', 'Wait a moment before asking for another code.');
    }
    return c.json({ ...issued, ...smsPayload() });
  });

  app.post('/me/phone/proof/verify', async (c) => {
    const { profile } = await session(c);
    if (!profile.phone_verified_at || !profile.phone) {
      return fail(c, 409, 'phone_unverified', 'Verify a number before changing it.');
    }
    const body = (await c.req.json().catch(() => null)) as { code?: unknown } | null;
    const code = String(body?.code ?? '').replace(/\D/g, '');
    if (code.length !== OTP_CODE_LENGTH) {
      return fail(c, 400, 'invalid_code', "That code isn't right. Check the SMS and try again.");
    }
    const check = await checkOtp(profile.phone, 'change_phone_proof', code, profile.id);
    if ('error' in check) {
      return fail(c, check.code === 'too_many_attempts' ? 429 : 400, check.code, check.error);
    }
    await consumeOtp(check.id);
    const proofToken = await createTicket(profile.id, 'phone_change');
    return c.json({ proofToken, expiresInSeconds: TICKET_TTL_MINUTES * 60 });
  });

  // ---------------------------------------------------------------------------
  // Customer password recovery (public)
  // ---------------------------------------------------------------------------

  /** Resolve the account a recovery attempt refers to. Never revealed to the caller. */
  const resolveRecoveryProfile = async (
    identifier: string,
  ): Promise<CustomerProfile | null> => {
    if (identifier.includes('@')) {
      const email = identifier.toLowerCase();
      const { data: authUserId } = await admin.rpc('staff_find_auth_user', { p_email: email });
      if (!authUserId || typeof authUserId !== 'string') return null;
      const profile = await deps.authProfile(authUserId);
      return profile && profile.role === 'customer' && profile.status === 'active' ? profile : null;
    }
    const phone = normalizePhone(identifier);
    if (!phone) return null;
    const { data } = await admin
      .from('profiles')
      .select('id, full_name, phone, phone_verified_at, role, status, auth_user_id')
      .eq('phone', phone)
      .not('phone_verified_at', 'is', null)
      .eq('status', 'active')
      .eq('role', 'customer')
      .maybeSingle();
    return (data as CustomerProfile | null) ?? null;
  };

  app.post('/auth/recover/request', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { identifier?: unknown } | null;
    const identifier = typeof body?.identifier === 'string' ? body.identifier.trim() : '';
    const reply = { ok: true, ...smsPayload() };
    if (!identifier) return fail(c, 400, 'invalid_identifier', 'Enter your phone number or email.');

    try {
      await throttle(admin, 'otp-req-ip', clientIp(c), 20, 60);
      await throttle(admin, 'recover-identifier', identifier.toLowerCase(), 6, 60);
    } catch (error) {
      if (error instanceof HTTPException && error.status === 429) {
        return fail(c, 429, 'too_many_attempts', 'Too many tries. Wait a little and try again.');
      }
      throw error;
    }

    const profile = await resolveRecoveryProfile(identifier);
    // Unknown, unverified or inactive accounts get the same answer and no SMS.
    if (!profile || !profile.phone || !profile.phone_verified_at) return c.json(reply);

    const issued = await issueOtp({
      phone: profile.phone,
      purpose: 'recover',
      profileId: profile.id,
      name: profile.full_name,
    });
    if ('error' in issued) return c.json(reply);
    await recordPhoneEvent(profile.id, 'recovery_requested', profile.phone);
    return c.json({ ...reply, ...('debugCode' in issued ? { debugCode: issued.debugCode } : {}) });
  });

  app.post('/auth/recover/verify', async (c) => {
    const body = (await c.req.json().catch(() => null)) as
      | { identifier?: unknown; code?: unknown }
      | null;
    const identifier = typeof body?.identifier === 'string' ? body.identifier.trim() : '';
    const code = String(body?.code ?? '').replace(/\D/g, '');
    if (!identifier || code.length !== OTP_CODE_LENGTH) {
      return fail(c, 400, 'invalid_code', "That code isn't right. Check the SMS and try again.");
    }

    const profile = await resolveRecoveryProfile(identifier);
    if (!profile || !profile.phone) {
      return fail(c, 400, 'invalid_code', "That code isn't right. Check the SMS and try again.");
    }
    const check = await checkOtp(profile.phone, 'recover', code, profile.id);
    if ('error' in check) {
      return fail(c, check.code === 'too_many_attempts' ? 429 : 400, check.code, check.error);
    }
    await consumeOtp(check.id);
    const resetToken = await createTicket(profile.id, 'password_reset');
    return c.json({ resetToken, expiresInSeconds: TICKET_TTL_MINUTES * 60 });
  });

  app.post('/auth/recover/reset', async (c) => {
    const body = (await c.req.json().catch(() => null)) as
      | { resetToken?: unknown; newPassword?: unknown }
      | null;
    const resetToken = typeof body?.resetToken === 'string' ? body.resetToken : '';
    const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';
    if (newPassword.length < 8) {
      return fail(c, 400, 'weak_password', 'Use a password with at least 8 characters.');
    }
    const ticket = await readTicket(resetToken, 'password_reset');
    if (!ticket) return fail(c, 400, 'invalid_token', 'That reset link has expired. Start again.');

    const profile = await deps.authProfile(ticket.profile_id);
    const { data: profileRow } = await admin
      .from('profiles')
      .select('id, full_name, phone, phone_verified_at, role, status, auth_user_id')
      .eq('id', ticket.profile_id)
      .maybeSingle();
    const target = (profileRow as CustomerProfile | null) ?? profile;
    if (!target) return fail(c, 400, 'invalid_token', 'That reset link has expired. Start again.');

    const { error: updateError } = await admin.auth.admin.updateUserById(target.auth_user_id, {
      password: newPassword,
    });
    if (updateError) {
      throw new HTTPException(500, { message: updateError.message, cause: 'password_reset' });
    }
    await consumeTicket(ticket.id);

    // A reset signs every handset out: the old password may be in someone else's hands.
    const { error: signOutError } = await admin
      .from('device_sessions')
      .update({ revoked_at: new Date().toISOString() })
      .eq('user_id', target.id)
      .is('revoked_at', null);
    if (signOutError) console.error('[phone] session revoke failed', signOutError.message);

    await recordPhoneEvent(target.id, 'recovery_completed', target.phone);
    if (target.phone) {
      try {
        await sendNotice(admin, {
          phone: target.phone,
          name: target.full_name,
          text: 'Your Gabfix password was changed. If this was not you, contact support.',
          purpose: 'customer_security_notice',
        });
      } catch (noticeError) {
        console.error('[phone] reset notice failed', noticeError instanceof Error ? noticeError.name : 'unknown');
      }
    }
    return c.json({ ok: true });
  });
}
