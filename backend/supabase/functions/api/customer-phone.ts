// Customer phone-request endpoints + shared OTP check.
// Installed from index.ts right after the /auth/refresh route (before registerStaffRoutes).

export type CustomerPhoneDeps = {
  admin: ReturnType<typeof createClient>;
  anonAuth: () => ReturnType<typeof createClient>;
  session: (c: import('npm:hono@4').Context) => Promise<{
    db: ReturnType<typeof createClient>;
    profile: {
      id: string;
      full_name: string;
      phone: string | null;
      role: string;
      status: string;
      auth_user_id: string;
    };
    userId: string;
  }>;
  fail: (
    c: import('npm:hono@4').Context,
    status: number,
    code: string,
    message: string,
  ) => import('npm:hono@4').Response;
  normalizePhone: (value: unknown) => string;
  otpHash: (phone: string, code: string) => Promise<string>;
  OTP_TTL_MINUTES: number;
  OTP_MAX_ATTEMPTS: number;
  OTP_RESEND_SECONDS: number;
  OTP_CODE_LENGTH: number;
  OTP_PEPPER: string;
  OTP_DEFAULT_CODE: string;
  OTP_DEBUG_RESPONSE: boolean;
  authProfile: (authUserId: string) => Promise<{
    id: string;
    full_name: string;
    phone: string | null;
    role: string;
    status: string;
    auth_user_id: string;
  } | null>;
  authSession: (
    session: { access_token: string; refresh_token: string; user: { email?: string | null } },
    profile: {
      id: string;
      full_name: string;
      phone: string | null;
      role: string;
      status: string;
      auth_user_id: string;
    },
  ) => {
    accessToken: string;
    refreshToken: string;
    user: {
      id: string;
      name: string;
      phone?: string;
      email?: string;
    };
  };
};

import { deliverCode, smsHttpError } from './sms.ts';
import { clientIp, throttle } from './staff-access.ts';

export default function customerPhoneRoutes(
  app: import('npm:hono@4').Hono,
  deps: CustomerPhoneDeps,
) {
  const {
    admin,
    anonAuth,
    session,
    fail,
    normalizePhone,
    otpHash,
    OTP_TTL_MINUTES,
    OTP_MAX_ATTEMPTS,
    OTP_RESEND_SECONDS,
    OTP_CODE_LENGTH,
    OTP_PEPPER,
    OTP_DEFAULT_CODE,
    OTP_DEBUG_RESPONSE,
    authProfile,
    authSession,
  } = deps;

  // ---------------------------------------------------------------------------
  // Shared OTP check
  // ---------------------------------------------------------------------------

  type PhoneOtpRow = {
    id: string;
    code_hash: string;
    attempts: number;
    expires_at: string;
  };

  const checkPhoneOtp = async (
    phone: string,
    code: string,
  ): Promise<{ valid: true } | { error: string; code: string }> => {
    const { data: row } = await admin
      .from('phone_otp_codes')
      .select('id, code_hash, attempts, expires_at')
      .eq('phone', phone)
      .is('consumed_at', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!row) {
      return {
        error: "That code isn't right. Check the SMS and try again.",
        code: 'invalid_code',
      };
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

    const matchesDefault =
      OTP_DEFAULT_CODE.length === OTP_CODE_LENGTH && code === OTP_DEFAULT_CODE;
    if (!matchesDefault && (await otpHash(phone, code)) !== row.code_hash) {
      await admin
        .from('phone_otp_codes')
        .update({ attempts: row.attempts + 1 })
        .eq('id', row.id);
      return {
        error: "That code isn't right. Check the SMS and try again.",
        code: 'invalid_code',
      };
    }

    return { valid: true };
  };

  async function consumePhoneOtp(id: string) {
    await admin
      .from('phone_otp_codes')
      .update({ consumed_at: new Date().toISOString() })
      .eq('id', id);
  }

  // ---------------------------------------------------------------------------
  // Authenticated customer phone endpoints
  // ---------------------------------------------------------------------------

  app.post('/me/phone/request', async (c) => {
    const { profile } = await session(c);

    const body = (await c.req.json().catch(() => null)) as
      | { phone?: unknown }
      | null;
    const phone = normalizePhone(body?.phone);

    if (!phone) return fail(c, 400, 'invalid_phone', 'Use a 10-digit number starting with 07.');

    if (profile.phone) {
      return fail(c, 409, 'phone_already_set', 'That account already has a phone number.');
    }

    const { data: existing } = await admin
      .from('profiles')
      .select('id, status')
      .eq('phone', phone)
      .maybeSingle();

    if (existing) {
      if (existing.id === profile.id) {
        return fail(c, 409, 'phone_already_set', 'That account already has a phone number.');
      }
      if (existing.status === 'active') {
        return fail(
          c,
          409,
          'phone_in_use',
          'That phone is already on another Gabfix account. Sign in with it instead.',
        );
      }
    }

    // Limits come before anything is stored or sent.
    try {
      await throttle(admin, 'otp-req-ip', clientIp(c), 20, 60);
      await throttle(admin, 'otp-req-phone', phone, 10, 24 * 60);
    } catch (error) {
      if (error instanceof HTTPException && error.status === 429) return fail(c, 429, 'too_many_attempts', 'Too many tries. Wait a little and try again.');
      throw error;
    }

    const since = new Date(Date.now() - OTP_RESEND_SECONDS * 1000).toISOString();
    const { data: recent } = await admin
      .from('phone_otp_codes')
      .select('id')
      .eq('phone', phone)
      .is('consumed_at', null)
      .gte('created_at', since)
      .limit(1)
      .maybeSingle();

    if (recent) {
      return fail(c, 429, 'otp_throttled', 'Wait a moment before asking for another code.');
    }

    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 10 ** OTP_CODE_LENGTH)
      .padStart(OTP_CODE_LENGTH, '0');

    const { data: row, error: insertError } = await admin
      .from('phone_otp_codes')
      .insert({
        phone,
        code_hash: await otpHash(phone, code),
        expires_at: new Date(Date.now() + OTP_TTL_MINUTES * 60_000).toISOString(),
      })
      .select('id')
      .single();

    if (insertError || !row)
      throw new HTTPException(500, { message: insertError?.message ?? 'otp_insert', cause: 'otp_insert' });

    if (OTP_DEBUG_RESPONSE) return c.json({ ok: true, debugCode: code });

    try {
      await deliverCode(admin, { phone, name: profile.full_name, code, purpose: 'customer_phone' });
    } catch (error) {
      await admin.from('phone_otp_codes').delete().eq('id', row.id);
      throw smsHttpError(error);
    }
    return c.json({ ok: true });
  });

  app.post('/me/phone/verify', async (c) => {
    const { profile } = await session(c);

    const body = (await c.req.json().catch(() => null)) as
      | { phone?: unknown; code?: unknown }
      | null;
    const phone = normalizePhone(body?.phone);
    const code = String(body?.code ?? '').replace(/\D/g, '');

    if (!phone || code.length !== OTP_CODE_LENGTH) {
      return fail(c, 400, 'invalid_code', "That code isn't right. Check the SMS and try again.");
    }

    if (profile.phone) {
      return fail(c, 409, 'phone_already_set', 'That account already has a phone number.');
    }

    const check = await checkPhoneOtp(phone, code);
    if (!check.valid) {
      return fail(
        c,
        check.code === 'too_many_attempts' ? 429 : 400,
        check.code,
        check.error,
      );
    }

    // The privilege-guard trigger allows service-role updates to profiles.phone
    // for the owner profile. Do not sign the caller in from this route.
    const { error: updateError } = await admin
      .from('profiles')
      .update({ phone })
      .eq('id', profile.id);

    if (updateError)
      throw new HTTPException(500, { message: updateError.message, cause: 'phone_update' });

    return c.json({ ok: true, phone });
  });

  // /auth/otp/verify now reuses the shared check instead of duplicating it.
  app.post('/auth/otp/verify', async (c) => {
    const body = (await c.req.json().catch(() => null)) as
      | { phone?: unknown; code?: unknown }
      | null;
    const phone = normalizePhone(body?.phone);
    const code = String(body?.code ?? '').replace(/\D/g, '');
    if (!phone || code.length !== OTP_CODE_LENGTH) {
      return fail(c, 400, 'invalid_code', "That code isn't right. Check the SMS and try again.");
    }

    const check = await checkPhoneOtp(phone, code);
    if (!check.valid) {
      return fail(
        c,
        check.code === 'too_many_attempts' ? 429 : 400,
        check.code,
        check.error,
      );
    }

    const { data: profile } = await admin
      .from('profiles')
      .select('id, full_name, phone, role, status, auth_user_id')
      .eq('phone', phone)
      .maybeSingle();
    if (!profile) {
      return fail(c, 404, 'account_not_found', 'No account uses that number yet. Create one first.');
    }
    if (profile.status !== 'active')
      return fail(c, 403, 'deactivated', 'This account is deactivated.');

    const { data: authUser } = await admin.auth.admin.getUserById(profile.auth_user_id);
    const email = authUser.user?.email;
    if (!email)
      return fail(c, 403, 'no_profile', 'No sign-in email is linked to this account.');

    const { data: link, error: linkError } = await admin.auth.admin.generateLink({
      type: 'magiclink',
      email,
    });
    const tokenHash = link?.properties?.hashed_token;
    if (linkError || !tokenHash) {
      throw new HTTPException(500, {
        message: linkError?.message ?? 'Could not create a session.',
        cause: 'otp_session',
      });
    }

    const { data: verified, error: verifyError } = await anonAuth().auth.verifyOtp({
      type: 'magiclink',
      token_hash: tokenHash,
    });
    if (verifyError || !verified.session) {
      throw new HTTPException(500, {
        message: verifyError?.message ?? 'Could not create a session.',
        cause: 'otp_session',
      });
    }

    if (profile.role !== 'customer') {
      return fail(c, 403, 'staff_sign_in', 'Staff sign in through this path is disabled. Use the staff flow.');
    }
    return c.json(authSession(verified.session, profile as never));
  });
}
