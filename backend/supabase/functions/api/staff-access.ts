// Staff access helpers and routes (guide §4 Phase 2–7).
//
// This module backs the staff sign-up, sign-in, recovery and owner routes. It is
// registered from index.ts (before /auth/refresh) and closes the two customer-route
// bypasses in Phase 8. All reads/writes to the auth tables use the service role;
// clients never read them (RLS on, no policies, revoked from anon + authenticated).
//
// Secrets used at runtime (function secrets or .env.local, never in code):
//   ADMIN_MASTER_CODE        – master/recovery code secret; ≥ 12 chars or the
//                              master-code feature is disabled.
//   STAFF_CODE_PEPPER       – optional pepper for code/OTP hashes; when unset the
//                              service key is the pepper.
//   STAFF_SMS_WEBHOOK_URL   – POST target for OTPs; when absent and echo is off,
//                              sign-in fails closed with 503 sms_not_configured.
//   STAFF_SMS_WEBHOOK_TOKEN – bearer for the webhook.
//
// Echo mode (no SMS channel): local stack, or STAFF_OTP_ECHO=true. In echo mode
// the OTP is returned in the challenge as debugCode and the server does nothing
// else. Echo is off whenever STAFF_SMS_WEBHOOK_URL is set (T19).

import { type Context } from 'npm:hono@4';
import { HTTPException } from 'npm:hono@4/http-exception';
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { debugAllowed, deliverCode, smsHttpError, type SmsPurpose } from './sms.ts';

// ---------------------------------------------------------------------------
// Hashing
// ---------------------------------------------------------------------------

const sha256Hex = async (data: string): Promise<string> => {
  const bytes = new TextEncoder().encode(data);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
};

/** Constant-time comparison of two hex strings. */
const safeEqual = (a: string, b: string): boolean => {
  if (a.length !== b.length) return false;
  let acc = 0;
  for (let i = 0; i < a.length; i++) {
    acc |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return acc === 0;
};

// ---------------------------------------------------------------------------
// Pepper and config
// ---------------------------------------------------------------------------

const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const STAFF_CODE_PEPPER = Deno.env.get('STAFF_CODE_PEPPER') ?? SERVICE_KEY;

const codeHash = async (code: string): Promise<string> =>
  sha256Hex(`${STAFF_CODE_PEPPER}:staff-code:${code}`);

// Owner codes are hashed by the database as plain SHA-256 of the raw 20 characters
// (no pepper). The code is case-insensitive on input: normalise to uppercase so the
// stored hash matches regardless of how the code was typed/pasted (the admin UI
// uppercases the field; the issue script also emits uppercase).
const ownerCodeHash = (value: string): Promise<string> => {
  const raw = value.replace(/^GBX-/i, '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return sha256Hex(raw);
};

const otpHash = async (challengeId: string, otp: string): Promise<string> =>
  sha256Hex(`${STAFF_CODE_PEPPER}:staff-otp:${challengeId}:${otp}`);

// ---------------------------------------------------------------------------
// Access codes
// ---------------------------------------------------------------------------

const ACCESS_ALPHABET =
  'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 symbols → byte & 31 is unbiased

const generateAccessCode = (): string => {
  const chars: string[] = new Array(12);
  const buf = new Uint8Array(12);
  crypto.getRandomValues(buf);
  for (let i = 0; i < 12; i++) {
    chars[i] = ACCESS_ALPHABET[buf[i] & 31];
  }
  return `${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}-${chars.slice(8, 12).join('')}`;
};

const normalizeCode = (value: string): string =>
  value.toUpperCase().replace(/[^A-Z0-9]/g, '');

// ---------------------------------------------------------------------------
// Passwords
// ---------------------------------------------------------------------------

const PBKDF2_ITERATIONS = 210000;
const SALT_BYTES = 16;
const HASH_BYTES = 32;

const hashPassword = async (password: string): Promise<string> => {
  const salt = new Uint8Array(SALT_BYTES);
  crypto.getRandomValues(salt);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    { name: 'PBKDF2', hash: 'SHA-256' },
    false,
    ['deriveBits'],
  );
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    keyMaterial,
    HASH_BYTES * 8,
  );
  const saltHex = [...new Uint8Array(salt)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const hashHex = [...new Uint8Array(derived)].map((b) => b.toString(16).padStart(2, '0')).join('');
  // Separators matter: without them the iteration count and the hex salt run
  // together and the count cannot be recovered.
  return `pbkdf2$${PBKDF2_ITERATIONS}$${saltHex}$${hashHex}`;
};

/**
 * Reads either the separated form (`pbkdf2$iter$salt$hash`) or the original run-together
 * form (`pbkdf2<iter><salt><hash>`), which is unambiguous only because the salt is always
 * 32 hex characters and the hash 64.
 */
const parseStoredHash = (stored: string): { iterStr: string; saltHex: string; hashHex: string } | null => {
  if (!stored.startsWith('pbkdf2')) return null;
  const rest = stored.slice(6);
  const separated = rest.split('$');
  if (separated.length === 4 && separated[0] === '') {
    const [, iterStr, saltHex, hashHex] = separated;
    if (!/^\d+$/.test(iterStr) || saltHex.length !== SALT_BYTES * 2 || hashHex.length !== HASH_BYTES * 2) return null;
    return { iterStr, saltHex, hashHex };
  }
  if (rest.length > HASH_BYTES * 2 + SALT_BYTES * 2) {
    const hashHex = rest.slice(-HASH_BYTES * 2);
    const saltHex = rest.slice(-(HASH_BYTES + SALT_BYTES) * 2, -(HASH_BYTES * 2));
    const iterStr = rest.slice(0, rest.length - (HASH_BYTES + SALT_BYTES) * 2);
    if (!/^\d+$/.test(iterStr) || !/^[0-9a-f]+$/.test(saltHex) || !/^[0-9a-f]+$/.test(hashHex)) return null;
    return { iterStr, saltHex, hashHex };
  }
  return null;
};

const verifyPassword = async (password: string, stored: string): Promise<boolean> => {
  const parsed = parseStoredHash(stored);
  if (!parsed) return false;
  const { iterStr, saltHex, hashHex } = parsed;
  const salt = new Uint8Array(hexToBytes(saltHex));
  const expectedHash = new Uint8Array(hexToBytes(hashHex));
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    { name: 'PBKDF2', hash: 'SHA-256' },
    false,
    ['deriveBits'],
  );
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: Number(iterStr), hash: 'SHA-256' },
    keyMaterial,
    HASH_BYTES * 8,
  );
  return safeEqual(hashHex, [...new Uint8Array(derived)].map((b) => b.toString(16).padStart(2, '0')).join(''));
};

const hexToBytes = (hex: string): number[] => {
  const bytes: number[] = [];
  for (let i = 0; i < hex.length; i += 2) {
    bytes.push(parseInt(hex.slice(i, i + 2), 16));
  }
  return bytes;
};

// ---------------------------------------------------------------------------
// Master-code check
// ---------------------------------------------------------------------------

const isMasterCode = async (input: string): Promise<boolean> => {
  const secret = Deno.env.get('ADMIN_MASTER_CODE');
  if (!secret || secret.length < 12) return false;
  // Callers pass the normalized (uppercase, punctuation-free) input, so the secret
  // has to be normalized the same way. Comparing it raw meant any secret with a
  // lowercase letter could never match, i.e. the owner code was always refused.
  const normalizedSecret = normalizeCode(secret);
  return safeEqual(
    await sha256Hex(`${STAFF_CODE_PEPPER}:staff-code:${input}`),
    await sha256Hex(`${STAFF_CODE_PEPPER}:staff-code:${normalizedSecret}`),
  );
};

// ---------------------------------------------------------------------------
// SMS delivery (Zavu) — one helper replaces the two copies of the message text
// ---------------------------------------------------------------------------

const deliverOtp = async (
  db: SupabaseClient,
  phone: string,
  recipientName: string | null,
  otp: string,
  purpose: SmsPurpose,
): Promise<void> => {
  if (debugAllowed()) {
    console.log('[staff] otp returned in echo mode'); // local only; the code is not logged
    return;
  }
  try {
    await deliverCode(db, { phone, name: recipientName, code: otp, purpose });
  } catch (error) {
    throw smsHttpError(error);
  }
};

// ---------------------------------------------------------------------------
// Throttle
// ---------------------------------------------------------------------------

const THROTTLE_PRUNE_MS = 24 * 60 * 60 * 1000;

export const throttle = async (
  db: SupabaseClient,
  kind: string,
  key: string,
  max: number,
  windowMin: number,
): Promise<void> => {
  const bucket = `${kind}:${key}`;
  const cutoff = new Date(Date.now() - windowMin * 60_000).toISOString();
  const { count } = await db
    .from('staff_auth_attempts')
    .select('id', { count: 'exact', head: true })
    .eq('bucket', bucket)
    .gte('created_at', cutoff);
  if (count >= max) {
    throw new HTTPException(429, { message: 'too_many_attempts', cause: 'too_many_attempts' });
  }
  await db.from('staff_auth_attempts').insert({ bucket, created_at: new Date().toISOString() });
  // Occasionally prune rows older than 24 h. Not awaited: a failed prune must not
  // fail the request.
  if (Math.random() < 0.02) {
    const pruneBefore = new Date(Date.now() - THROTTLE_PRUNE_MS).toISOString();
    void db.from('staff_auth_attempts').delete().lt('created_at', pruneBefore);
  }
};

// ---------------------------------------------------------------------------
// Challenge + OTP
// ---------------------------------------------------------------------------

const OTP_LENGTH = 6;
const OTP_TTL_MINUTES = 10;
const OTP_MAX_ATTEMPTS = 5;
const OTP_RESEND_SECONDS = 60;

const generateOtp = (): string => {
  const buf = new Uint8Array(OTP_LENGTH);
  crypto.getRandomValues(buf);
  let value = 0;
  for (let i = 0; i < OTP_LENGTH; i++) {
    value = value * 10 + (buf[i] % 10);
  }
  return String(value).padStart(OTP_LENGTH, '0');
};

type ChallengeResponse = {
  challengeId: string;
  phoneMasked: string;
  otpLength: number;
  resendAfterSeconds: number;
  debugCode?: string;
};

const maskPhone = (phone: string): string => {
  if (phone.length !== 10) return phone;
  return `${phone.slice(0, 4)} ••• ${phone.slice(6)}`;
};

const startChallenge = async (
  db: SupabaseClient,
  purpose: 'signup' | 'login' | 'recover' | 'phone_setup',
  surface: 'admin' | 'erp',
  phone: string,
  codeId: string | null,
  master: boolean,
  payload: Record<string, unknown> | null,
  /** profiles.id of the account this challenge belongs to; needed to mint a session. */
  profileId: string | null = null,
  /** owner_access_codes.owner_code_id when the code being redeemed is an owner code. */
  ownerCodeId: string | null = null,
  /** recipient's full name, used for the SMS greeting. */
  recipientName: string | null = null,
): Promise<ChallengeResponse> => {
  const challengeId = crypto.randomUUID();
  const otp = generateOtp();
  const expiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60_000).toISOString();
  const { error: challengeError } = await db.from('staff_challenges').insert({
    id: challengeId,
    purpose,
    surface,
    phone,
    otp_hash: await otpHash(challengeId, otp),
    attempts: 0,
    code_id: codeId,
    owner_code_id: ownerCodeId,
    master,
    payload,
    profile_id: profileId,
    expires_at: expiresAt,
    last_sent_at: new Date().toISOString(),
  });
  // A rejected insert (for example a purpose the check constraint does not allow) used
  // to be ignored, and the technician only saw "that code is not right".
  if (challengeError) {
    throw new HTTPException(500, { message: challengeError.message, cause: 'challenge_insert' });
  }
  // `otp` is the variable generated above: the same value that was hashed and stored.
  await deliverOtp(db, phone, recipientName, otp, `staff_${purpose}` as SmsPurpose);

  const response: ChallengeResponse = {
    challengeId,
    phoneMasked: maskPhone(phone),
    otpLength: OTP_LENGTH,
    resendAfterSeconds: OTP_RESEND_SECONDS,
  };
  // Echo only in debug mode: on a hosted project the challenge response must never
  // carry the code, or whoever starts the flow could skip the SMS factor entirely.
  if (debugAllowed()) response.debugCode = otp;
  return response;
};

// ---------------------------------------------------------------------------
// Session minting (magic-link exchange, same pattern as /auth/otp/verify)
// ---------------------------------------------------------------------------

const mintSession = async (
  adminClient: SupabaseClient,
  anonAuth: () => SupabaseClient,
  authUserId: string,
): Promise<{ accessToken: string; refreshToken: string; user: { id: string; name: string; phone?: string; email?: string; role: string } }> => {
  const { data: profile } = await adminClient
    .from('profiles')
    .select('id, full_name, phone, role')
    .eq('auth_user_id', authUserId)
    .maybeSingle();
  const profileId = profile?.id;
  const name = profile?.full_name ?? 'Staff';
  const phone = profile?.phone ?? undefined;
  const role = profile?.role ?? 'staff';

  // supabase-js v2 admin calls resolve with `{ data, error }`, so the user sits
  // under `data`.
  const { data: userResult } = await adminClient.auth.admin.getUserById(authUserId);
  const email = userResult?.user?.email;
  if (!email) throw new Error('no_email');

  const { data: link, error: linkError } = await adminClient.auth.admin.generateLink({ type: 'magiclink', email });
  const tokenHash = link?.properties?.hashed_token;
  if (linkError || !tokenHash) {
    throw new Error('otp_session');
  }

  const anon = anonAuth();
  const { data: verified, error: verifyError } = await anon.auth.verifyOtp({ type: 'magiclink', token_hash: tokenHash });
  if (verifyError || !verified.session) {
    throw new Error('otp_session');
  }

  return {
    accessToken: verified.session.access_token,
    refreshToken: verified.session.refresh_token,
    user: { id: profileId ?? authUserId, name, phone, email, role },
  };
};

// ---------------------------------------------------------------------------
// Lock the Supabase password (random secret nobody knows)
// ---------------------------------------------------------------------------

const lockAuthPassword = async (adminClient: SupabaseClient, authUserId: string): Promise<void> => {
  const randomBytes = new Uint8Array(32);
  crypto.getRandomValues(randomBytes);
  const randomSecret = [...randomBytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  await adminClient.auth.admin.updateUserById(authUserId, { password: randomSecret });
};

// ---------------------------------------------------------------------------
// Audit
// ---------------------------------------------------------------------------

const audit = async (
  db: SupabaseClient,
  actorId: string | null,
  action: string,
  recordId: string | null,
  new_value: Record<string, unknown> | null,
): Promise<void> => {
  try {
    await db.from('audit_log').insert({
      actor_id: actorId ?? null,
      action,
      table_name: 'staff_access',
      record_id: recordId ?? null,
      new_value: new_value ?? null,
    });
  } catch (error) {
    console.error('[staff] audit_write_failed', error instanceof Error ? error.message : String(error));
  }
};

// ---------------------------------------------------------------------------
// Shared helpers for the handlers
// ---------------------------------------------------------------------------

const ADMIN_ROLES_ON_ADMIN_SURFACE = new Set(['admin', 'manager', 'customer_relations']);
const ADMIN_ROLES_ON_ERP_SURFACE = new Set(['admin', 'manager', 'customer_relations', 'sales_operator', 'technician', 'laundry_operator']);

type InviteRole = 'manager' | 'customer_relations' | 'sales_operator' | 'technician' | 'laundry_operator';
const INVITE_ROLES: InviteRole[] = ['manager', 'customer_relations', 'sales_operator', 'technician', 'laundry_operator'];
const INVITE_ROLES_SET = new Set<InviteRole>(INVITE_ROLES);

const allowedRoleOnSurface = (role: string, surface: 'admin' | 'erp'): boolean =>
  surface === 'admin'
    ? ADMIN_ROLES_ON_ADMIN_SURFACE.has(role as 'admin' | 'manager' | 'customer_relations')
    : ADMIN_ROLES_ON_ERP_SURFACE.has(role as 'admin' | 'manager' | 'customer_relations' | 'sales_operator' | 'technician' | 'laundry_operator');

const invalidSurface = (c: Context) =>
  c.json({ error: { code: 'invalid_surface', message: 'Use the admin dashboard or the staff app — not both.' } }, 400);

const nowIso = () => new Date().toISOString();

export const clientIp = (c: Context): string => {
  const forwarded = (c.req.header('x-forwarded-for') ?? '').split(',')[0]?.trim();
  return forwarded || 'unknown';
};

// ---------------------------------------------------------------------------
// Route handlers
// ---------------------------------------------------------------------------

interface StaffDeps {
  admin: SupabaseClient;
  anonAuth: () => SupabaseClient;
  session: (c: Context) => Promise<{ db: SupabaseClient; profile: { id: string; full_name: string; phone: string | null; role: string; status: string }; userId: string }>;
  fail: (c: Context, status: number, code: string, message: string) => Response;
  normalizePhone: (value: unknown) => string;
  serviceKey: string;
  otpDebug: boolean;
}

/** Public: start sign-up with a master or invite code. */
const signupStart = async (c: Context, deps: StaffDeps) => {
  const body = (await c.req.json().catch(() => null)) as
    | { surface?: unknown; code?: unknown; fullName?: unknown; email?: unknown; phone?: unknown; password?: unknown }
    | null;
  const surface = typeof body?.surface === 'string' ? body.surface.toLowerCase() : '';
  if (surface !== 'admin' && surface !== 'erp') return invalidSurface(c);

  const codeRaw = typeof body?.code === 'string' ? body.code : '';
  const fullName = typeof body?.fullName === 'string' ? body.fullName.trim() : '';
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const phoneRaw = body?.phone;
  const password = typeof body?.password === 'string' ? body.password : '';

  if (!codeRaw) return deps.fail(c, 400, 'missing_code', 'Enter an access code.');
  if (fullName.length < 2 || fullName.length > 80) return deps.fail(c, 400, 'invalid_name', 'Use a full name between 2 and 80 characters.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return deps.fail(c, 400, 'invalid_email', 'Use a valid work email.');
  const phone = deps.normalizePhone(phoneRaw);
  if (!phone) return deps.fail(c, 400, 'invalid_phone', 'Use a 10-digit number starting with 07.');
  if (password.length < 8 || !/[a-zA-Z]/.test(password) || !/[0-9]/.test(password) || password.toLowerCase() === email) {
    return deps.fail(c, 400, 'weak_password', 'Use a password with at least 8 characters, a letter and a digit, and not your email.');
  }

  try {
    await throttle(deps.admin, 'code-ip', clientIp(c), 30, 15);
  } catch (error) {
    if (error instanceof HTTPException && error.status === 429) return deps.fail(c, 429, 'too_many_attempts', 'Too many code attempts. Wait a little and try again.');
    throw error;
  }

  const normalizedCode = normalizeCode(codeRaw);
  const codeHashValue = await codeHash(normalizedCode);

  let isMaster = false;
  let role: string;
  let codeId: string | null = null;
  let inviteePhoneMatch = true;
  let ownerCodeId: string | null = null;

  // An Auth 2 owner code is a third way in: it always creates an admin, and it is
  // checked before the staff invite lookup because its hash scheme is different.
  const ownerHashValue = await ownerCodeHash(codeRaw);
  const { data: ownerIsOpen } = await deps.admin.rpc('owner_code_check', { p_code_hash: ownerHashValue });

  if (await isMasterCode(normalizedCode)) {
    if (surface !== 'admin') return deps.fail(c, 403, 'wrong_surface', 'The owner code is only for the admin dashboard.');
    isMaster = true;
    role = 'admin';
  } else if (ownerIsOpen === true) {
    if (surface !== 'admin') return deps.fail(c, 403, 'wrong_surface', 'The owner code is only for the admin dashboard.');
    const { data: ownerRow } = await deps.admin
      .from('owner_codes_overview')
      .select('owner_code_id')
      .eq('code_hash', ownerHashValue)
      .maybeSingle();
    if (!ownerRow) return deps.fail(c, 400, 'invalid_code', 'That code is not valid. Check it and try again.');
    ownerCodeId = ownerRow.owner_code_id as string;
    role = 'admin';
  } else {
    // Find an open invite by hash.
    const { data: codeRow } = await deps.admin
      .from('staff_access_codes')
      .select('id, code_hash, kind, role, target_profile_id, invitee_phone, expires_at, revoked_at, consumed_at')
      .eq('code_hash', codeHashValue)
      .is('consumed_at', null)
      .is('revoked_at', null)
      .maybeSingle();
    if (!codeRow || codeRow.kind !== 'invite') return deps.fail(c, 400, 'invalid_code', 'That code is not valid. Check it and try again.');
    if (new Date(codeRow.expires_at).getTime() < Date.now()) return deps.fail(c, 400, 'invalid_code', 'That code is not valid. Check it and try again.');
    if (codeRow.revoked_at) return deps.fail(c, 400, 'invalid_code', 'That code is not valid. Check it and try again.');
    if (!allowedRoleOnSurface(codeRow.role, surface)) return deps.fail(c, 403, 'wrong_surface', 'That code is meant for a different app.');

    codeId = codeRow.id;
    role = codeRow.role;
    if (codeRow.invitee_phone) {
      if (codeRow.invitee_phone !== phone) return deps.fail(c, 400, 'phone_mismatch', 'That code was issued for a different phone.');
      inviteePhoneMatch = true;
    }
  }

  // Conflicts.
  const { data: phoneProfile } = await deps.admin
    .from('profiles')
    .select('id')
    .eq('phone', phone)
    .maybeSingle();
  if (phoneProfile) return deps.fail(c, 409, 'phone_in_use', 'That phone is already on a Gabfix profile.');

  // Look the email up through the profile RPC rather than an admin-API method, which
  // is not present in every supabase-js version (it threw here and 500'd sign-up).
  const existingAuthUserId = await findAuthUserIdByEmail(deps.admin, email);
  if (existingAuthUserId) {
    return deps.fail(c, 409, 'account_exists', 'An account already uses that email.');
  }

  const passwordHash = await hashPassword(password);
  const payload = { fullName, email, role, passwordHash };

  const challenge = await startChallenge(
    deps.admin, 'signup', surface, phone, codeId, isMaster, payload, null, ownerCodeId, fullName,
  );
  return c.json(challenge);
};

/** Complete sign-up from OTP verify. */
/** The challenge claimed by `otpVerify`; it is already consumed when we get here. */
type ClaimedChallenge = {
  id: string;
  purpose: string;
  surface: string;
  phone: string;
  code_id: string | null;
  owner_code_id: string | null;
  master: boolean;
  payload: Record<string, unknown> | null;
  profile_id: string | null;
};

const completeSignup = async (
  c: Context,
  deps: StaffDeps,
  challengeId: string,
  claimedChallenge: ClaimedChallenge,
): Promise<Response> => {
  const payload = (claimedChallenge.payload as { fullName?: string; email?: string; role?: string; passwordHash?: string } | null) ?? {};
  const fullName = payload.fullName as string | undefined;
  const email = payload.email as string | undefined;
  const role = payload.role as string | undefined;
  const passwordHash = payload.passwordHash as string | undefined;

  if (!fullName || !email || !role || !passwordHash) {
    return deps.fail(c, 500, 'signup_failed', 'We could not finish creating that account. Start over.');
  }

  // Claim the owner code before any account is created, so exactly one signup can
  // consume it even if two challenges are verified at the same time.
  let ownerCodeHashValue: string | null = null;
  if (claimedChallenge.owner_code_id) {
    const { data: ownerScoped } = await deps.admin
      .from('owner_codes_overview')
      .select('code_hash')
      .eq('owner_code_id', claimedChallenge.owner_code_id)
      .maybeSingle();
    ownerCodeHashValue = (ownerScoped?.code_hash as string | undefined) ?? null;
    if (!ownerCodeHashValue) {
      return deps.fail(c, 400, 'invalid_code', 'That code is no longer valid. Start over.');
    }
    const { data: won } = await deps.admin.rpc('owner_code_claim', { p_code_hash: ownerCodeHashValue });
    if (won !== true) {
      return deps.fail(c, 400, 'invalid_code', 'That code is no longer valid. Start over.');
    }
  }

  // Claim the access code atomically.
  if (claimedChallenge.code_id) {
    const nowStr = nowIso();
    const { data: claimedCode } = await deps.admin
      .from('staff_access_codes')
      .update({ consumed_at: nowStr })
      .eq('id', claimedChallenge.code_id)
      .is('consumed_at', null)
      .is('revoked_at', null)
      .gt('expires_at', nowStr)
      .select('id, role')
      .maybeSingle();
    if (!claimedCode) {
      return deps.fail(c, 400, 'invalid_code', 'That code is no longer valid. Start over.');
    }
    // The role claimed here wins (atomic claim).
    const claimedRole = claimedCode.role;
    if (!allowedRoleOnSurface(claimedRole, claimedChallenge.surface)) {
      return deps.fail(c, 403, 'wrong_surface', 'That code is meant for a different app.');
    }
    if (claimedRole !== role) {
      // Code carries a different role than the one from the master path; use the code's role.
      // (Master path already set role='admin' which matches the only master-code role.)
    }
  }

  // Create the auth user with a random secret password.
  const randomSecret = crypto.randomUUID() + crypto.randomUUID();
  const { data: authUser, error: createError } = await deps.admin.auth.admin.createUser({
    email,
    password: randomSecret,
    email_confirm: true,
    user_metadata: { full_name: fullName, phone: claimedChallenge.phone },
  });
  if (createError || !authUser) {
    return deps.fail(c, 500, 'signup_failed', 'We could not finish creating that account. Start over.');
  }
  // `createUser` resolves with `{ data: { user } }`, not the user itself; reading
  // `.id` off the wrapper returned undefined and abandoned a half-made account.
  const createdUser = authUser as { id?: string; user?: { id?: string } };
  const authUserId = createdUser.user?.id ?? createdUser.id;
  if (!authUserId) {
    return deps.fail(c, 500, 'signup_failed', 'We could not finish creating that account. Start over.');
  }

  let step = 'profile_update';
  try {
    // Update the profile created by handle_new_user.
    // The number was proved by the OTP that got here, so it is recorded as verified.
    const { error: profileUpdateError } = await deps.admin
      .from('profiles')
      .update({
        full_name: fullName,
        phone: claimedChallenge.phone,
        phone_verified_at: nowIso(),
        role,
        status: 'active',
      })
      .eq('auth_user_id', authUserId);
    if (profileUpdateError) throw new Error(`profile_update: ${profileUpdateError.message}`);
    step = 'profile_read';

    // staff_credentials keys on profiles.id, not the auth user id.
    const { data: newProfile } = await deps.admin
      .from('profiles')
      .select('id')
      .eq('auth_user_id', authUserId)
      .maybeSingle();
    if (!newProfile) throw new Error('profile_missing');
    step = 'credentials_upsert';

    // Upsert staff_credentials.
    const { error: credentialsError } = await deps.admin.from('staff_credentials').upsert({
      profile_id: newProfile.id,
      password_hash: passwordHash,
      updated_at: nowIso(),
    }, { onConflict: 'profile_id' });
    if (credentialsError) throw new Error(`credentials_upsert: ${credentialsError.message}`);
    step = 'technician_profile';

    // Technician_profiles for technician role (upsert by user_id).
    // `technician_profiles.user_id` references profiles.id, not the auth user id.
    if (role === 'technician') {
      // Skills and photo chosen when the invite was issued. Without skills the
      // technician cannot be assigned, because dispatch requires the skills a
      // booking asks for; without the photo the customer sees only initials.
      let inviteSkills: string[] = [];
      let invitePhoto: string | null = null;
      if (claimedChallenge.code_id) {
        step = 'technician_invite';
        const { data: invite } = await deps.admin
          .from('staff_access_codes')
          .select('skill_ids, photo_path')
          .eq('id', claimedChallenge.code_id)
          .maybeSingle();
        inviteSkills = Array.isArray(invite?.skill_ids) ? (invite!.skill_ids as string[]) : [];
        invitePhoto = typeof invite?.photo_path === 'string' ? (invite.photo_path as string) : null;
      }

      await deps.admin.from('technician_profiles').upsert({
        user_id: newProfile.id,
        display_name: fullName,
        ...(invitePhoto ? { photo_path: invitePhoto } : {}),
      }, { onConflict: 'user_id' });

      if (inviteSkills.length > 0) {
        step = 'technician_skills';
        const { error: skillError } = await deps.admin
          .from('technician_skills')
          .upsert(
            inviteSkills.map((skillId) => ({ technician_id: newProfile.id, skill_id: skillId })),
            { onConflict: 'technician_id,skill_id' },
          );
        if (skillError) throw new Error(`technician_skills: ${skillError.message}`);
      }
    }

    // Burn the owner code now that the owner exists: finish() moves it to 'used'.
    if (ownerCodeHashValue) {
      await deps.admin.rpc('owner_code_finish', { p_code_hash: ownerCodeHashValue, p_actor_id: newProfile.id });
    }

    // Mark the code consumed. `consumed_by` references profiles.id.
    if (claimedChallenge.code_id) {
      await deps.admin
        .from('staff_access_codes')
        .update({ consumed_by: newProfile.id })
        .eq('id', claimedChallenge.code_id);
    }

    await audit(deps.admin, authUserId, 'staff_signup', claimedChallenge.code_id ?? null, {
      role,
      via: claimedChallenge.master ? 'master_code' : 'invite_code',
      code_id: claimedChallenge.code_id,
      surface: claimedChallenge.surface,
    });

    // Lock the Supabase password.
    await lockAuthPassword(deps.admin, authUserId);

    // Mint the session.
    const session = await mintSession(deps.admin, deps.anonAuth, authUserId);
    return c.json(session);
  } catch (error) {
    console.error('[staff] signup failed', step, error instanceof Error ? error.message : String(error));
    // Rollback: delete the auth user (cascades profile) and un-consume the code.
    try {
      await deps.admin.auth.admin.deleteUser(authUserId);
    } catch {
      // best effort
    }
    // Hand the owner code back so the owner can retry after a failed signup.
    if (ownerCodeHashValue) {
      try {
        await deps.admin.rpc('owner_code_release', { p_code_hash: ownerCodeHashValue });
      } catch {
        // best effort
      }
    }
    if (claimedChallenge.code_id) {
      try {
        await deps.admin
          .from('staff_access_codes')
          .update({ consumed_at: null, consumed_by: null })
          .eq('id', claimedChallenge.code_id);
      } catch {
        // best effort
      }
    }
    return deps.fail(c, 500, 'signup_failed', 'We could not finish creating that account. Start over.');
  }
};

/**
 * Finds the Auth user id for a work email. The SQL helper is the fast path; when it is
 * missing or broken on a project (for example an older database without the
 * `staff_find_auth_user` fix), the Auth admin list is used instead. Without this
 * fallback every password looked wrong, because the lookup error was read as an
 * unknown email.
 */
async function findAuthUserIdByEmail(
  adminClient: SupabaseClient,
  email: string,
): Promise<string | null> {
  const { data, error } = await adminClient.rpc('staff_find_auth_user', { p_email: email });
  if (!error && typeof data === 'string' && data) return data;

  for (let page = 1; page <= 20; page += 1) {
    const { data: listed, error: listError } = await adminClient.auth.admin.listUsers({
      page,
      perPage: 200,
    });
    if (listError) return null;
    const users = listed?.users ?? [];
    const match = users.find((user) => (user.email ?? '').toLowerCase() === email.toLowerCase());
    if (match) return match.id;
    if (users.length < 200) return null;
  }
  return null;
}

/** Public: first factor of sign-in. Returns a challenge, no tokens. */
const login = async (c: Context, deps: StaffDeps) => {
  const body = (await c.req.json().catch(() => null)) as { surface?: unknown; email?: unknown; password?: unknown } | null;
  const surface = typeof body?.surface === 'string' ? body.surface.toLowerCase() : '';
  if (surface !== 'admin' && surface !== 'erp') return invalidSurface(c);

  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!email || !password) return deps.fail(c, 400, 'missing_credentials', 'Enter your work email and password.');

  try {
    await throttle(deps.admin, 'login-ip', clientIp(c), 40, 15);
    await throttle(deps.admin, 'login-email', email, 8, 15);
  } catch (error) {
    if (error instanceof HTTPException && error.status === 429) return deps.fail(c, 429, 'too_many_attempts', 'Too many sign-in attempts. Wait a little and try again.');
    throw error;
  }

  // PostgREST builders resolve with `{ data, error }`; they never reject, so an
  // error has to be read off the result rather than caught.
  const authUserIdValue = await findAuthUserIdByEmail(deps.admin, email);

  let profile: { id: string; full_name: string; phone: string | null; role: string; status: string; auth_user_id: string } | null = null;
  let verified = false;

  if (authUserIdValue) {
    const { data: p } = await deps.admin
      .from('profiles')
      .select('id, full_name, phone, phone_verified_at, role, status, auth_user_id')
      .eq('auth_user_id', authUserIdValue)
      .maybeSingle();
    if (p) profile = p;
  }

  if (!profile) {
    // Unknown email: dummy hash to equalise timing, then the same message.
    await hashPassword(password).catch(() => undefined);
    return deps.fail(c, 401, 'invalid_credentials', 'That email and password do not match.');
  }

  if (profile.status !== 'active') return deps.fail(c, 403, 'deactivated', 'This account is deactivated.');
  if (!allowedRoleOnSurface(profile.role, surface)) return deps.fail(c, 403, 'wrong_surface', 'That account cannot sign in to this app.');
  // The password is only the first factor; the OTP goes to the number on file, so
  // receiving it proves the number. An account with a number that was never
  // marked verified (created before that flag existed, or set by an owner) can
  // still sign in, and the verify step marks the number. An account with no
  // number at all must be reset by an owner first.
  if (!profile.phone) {
    return deps.fail(
      c,
      409,
      'phone_unverified',
      "This account has no phone number. Ask your administrator to reset your phone number.",
    );
  }

  // A PostgREST result is an object, so testing the builder's return value is always
  // truthy; the stored hash has to be read off `data` instead.
  const { data: credential } = await deps.admin
    .from('staff_credentials')
    .select('password_hash')
    .eq('profile_id', profile.id)
    .maybeSingle();
  const stored = credential?.password_hash;

  if (stored && (await verifyPassword(password, stored))) {
    verified = true;
  } else {
    // Two cases land here: an account with no staff_credentials row yet, and an
    // account whose two password stores drifted apart (the password was changed
    // through Supabase Auth or the desk, so the saved hash is stale). Every staff
    // Auth password is locked to a random secret, so this only accepts the real
    // password; on success the hash is saved again and the Auth password re-locked.
    const { data: legacy, error: legacyError } = await deps.anonAuth().auth.signInWithPassword({ email, password });
    if (legacyError || !legacy.session) {
      return deps.fail(c, 401, 'invalid_credentials', 'That email and password do not match.');
    }
    // Revoke the legacy session, save credentials, lock the password.
    try {
      await deps.admin.auth.admin.signOut(legacy.session.access_token).catch(() => undefined);
    } catch {
      // best effort
    }
    const passwordHash = await hashPassword(password);
    await deps.admin.from('staff_credentials').upsert({
      profile_id: profile.id,
      password_hash: passwordHash,
      updated_at: nowIso(),
    }, { onConflict: 'profile_id' });
    await lockAuthPassword(deps.admin, profile.auth_user_id);
    verified = true;
  }

  const challenge = await startChallenge(
    deps.admin,
    'login',
    surface,
    profile.phone,
    null,
    false,
    { email, role: profile.role },
    profile.id,
    null,
    profile.full_name,
  );
  return c.json(challenge);
};

/** Public: start recovery with a master or recovery code. */
const recoverStart = async (c: Context, deps: StaffDeps) => {
  const body = (await c.req.json().catch(() => null)) as { surface?: unknown; code?: unknown; email?: unknown; newPassword?: unknown; phone?: unknown } | null;
  const surface = typeof body?.surface === 'string' ? body.surface.toLowerCase() : '';
  if (surface !== 'admin' && surface !== 'erp') return invalidSurface(c);

  const codeRaw = typeof body?.code === 'string' ? body.code : '';
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';

  if (!codeRaw) return deps.fail(c, 400, 'missing_code', 'Enter a recovery or master code.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return deps.fail(c, 400, 'invalid_email', 'Use a valid work email.');
  if (newPassword.length < 8 || !/[a-zA-Z]/.test(newPassword) || !/[0-9]/.test(newPassword) || newPassword.toLowerCase() === email) {
    return deps.fail(c, 400, 'weak_password', 'Use a password with at least 8 characters, a letter and a digit, and not your email.');
  }

  try {
    await throttle(deps.admin, 'code-ip', clientIp(c), 30, 15);
    await throttle(deps.admin, 'recover-email', email, 6, 15);
  } catch (error) {
    if (error instanceof HTTPException && error.status === 429) return deps.fail(c, 429, 'too_many_attempts', 'Too many recovery attempts. Wait a little and try again.');
    throw error;
  }

  const normalizedCode = normalizeCode(codeRaw);
  const newPasswordHash = await hashPassword(newPassword);

  // Find the profile by email.
  const authUserIdValue = await findAuthUserIdByEmail(deps.admin, email);

  let profile: { id: string; full_name: string; phone: string | null; role: string; status: string; auth_user_id: string; phone_verified_at?: string | null } | null = null;
  if (authUserIdValue) {
    const { data: p } = await deps.admin
      .from('profiles')
      .select('id, full_name, phone, phone_verified_at, role, status, auth_user_id')
      .eq('auth_user_id', authUserIdValue)
      .maybeSingle();
    if (p) profile = p;
  }
  if (!profile) return deps.fail(c, 400, 'invalid_code', 'That code and email do not match a Gabfix profile.');

  let isMaster = false;
  let codeId: string | null = null;
  let ownerCodeId: string | null = null;

  const ownerHashValue = await ownerCodeHash(codeRaw);
  const { data: ownerIsOpen } = await deps.admin.rpc('owner_code_check', { p_code_hash: ownerHashValue });

  if (await isMasterCode(normalizedCode)) {
    if (surface !== 'admin') return deps.fail(c, 403, 'wrong_surface', 'The owner code is only for the admin dashboard.');
    if (profile.role !== 'admin') return deps.fail(c, 400, 'invalid_code', 'That code and email do not match a Gabfix profile.');
    isMaster = true;
  } else if (ownerIsOpen === true) {
    // Owner recovery code: only an owner account, and only on the admin dashboard.
    if (surface !== 'admin') return deps.fail(c, 403, 'wrong_surface', 'The owner code is only for the admin dashboard.');
    if (profile.role !== 'admin') return deps.fail(c, 400, 'invalid_code', 'That code and email do not match a Gabfix profile.');
    const { data: ownerRow } = await deps.admin
      .from('owner_codes_overview')
      .select('owner_code_id')
      .eq('code_hash', ownerHashValue)
      .maybeSingle();
    if (!ownerRow) return deps.fail(c, 400, 'invalid_code', 'That code and email do not match a Gabfix profile.');
    ownerCodeId = ownerRow.owner_code_id as string;
  } else {
    // Recovery code: must match target_profile_id.
    const codeHashValue = await codeHash(normalizedCode);
    const { data: codeRow } = await deps.admin
      .from('staff_access_codes')
      .select('id, code_hash, kind, role, target_profile_id, expires_at, revoked_at, consumed_at')
      .eq('code_hash', codeHashValue)
      .is('consumed_at', null)
      .is('revoked_at', null)
      .maybeSingle();
    if (!codeRow || codeRow.kind !== 'recovery' || codeRow.target_profile_id !== profile.id) {
      return deps.fail(c, 400, 'invalid_code', 'That code and email do not match a Gabfix profile.');
    }
    if (new Date(codeRow.expires_at).getTime() < Date.now()) return deps.fail(c, 400, 'invalid_code', 'That code and email do not match a Gabfix profile.');
    if (profile.status !== 'active') return deps.fail(c, 403, 'deactivated', 'This account is deactivated.');
    if (!allowedRoleOnSurface(profile.role, surface)) return deps.fail(c, 403, 'wrong_surface', 'That account cannot recover on this app.');
    codeId = codeRow.id;
  }

  // A number an administrator cleared: this recovery also sets a new one, because
  // the code was issued for exactly this account. An unverified number that is still
  // attached is refused, so nobody can redirect recovery by typing a new one.
  if (!profile.phone) {
    const phoneRaw = typeof body?.phone === 'string' ? body.phone : '';
    const newPhone = phoneRaw ? deps.normalizePhone(phoneRaw) : '';
    if (!newPhone) {
      return deps.fail(c, 409, 'phone_required', 'Enter the new phone number to use for this account.');
    }
    const { data: holder } = await deps.admin
      .from('profiles')
      .select('id')
      .eq('phone', newPhone)
      .maybeSingle();
    if (holder && holder.id !== profile.id) {
      return deps.fail(c, 409, 'phone_in_use', 'That phone is already on another Gabfix account.');
    }
    const setupChallenge = await startChallenge(
      deps.admin,
      'phone_setup',
      surface,
      newPhone,
      codeId,
      isMaster,
      { email, newPasswordHash, role: profile.role, newPhone },
      profile.id,
      ownerCodeId,
      profile.full_name,
    );
    return c.json(setupChallenge);
  }
  // A number that was never marked verified still receives the recovery code, and
  // the OTP to it is what proves ownership. A cleared number is handled above.
  const challenge = await startChallenge(
    deps.admin,
    'recover',
    surface,
    profile.phone,
    codeId,
    isMaster,
    { email, newPasswordHash, role: profile.role },
    profile.id,
    ownerCodeId,
    profile.full_name,
  );
  return c.json(challenge);
};

/** Complete recovery from OTP verify. */
const completeRecovery = async (
  c: Context,
  deps: StaffDeps,
  challengeId: string,
  claimedChallenge: ClaimedChallenge,
): Promise<Response> => {
  const payload = (claimedChallenge.payload as {
    email?: string;
    newPasswordHash?: string;
    role?: string;
    newPhone?: string;
  } | null) ?? {};
  const email = payload.email as string | undefined;
  const newPasswordHash = payload.newPasswordHash as string | undefined;
  const role = payload.role as string | undefined;
  const newPhone = payload.newPhone as string | undefined;

  if (!email || !newPasswordHash) return deps.fail(c, 500, 'recovery_failed', 'We could not finish resetting that password. Start over.');

  // Claim the owner code before touching the account, so exactly one recovery wins.
  let ownerCodeHashValue: string | null = null;
  if (claimedChallenge.owner_code_id) {
    const { data: ownerScoped } = await deps.admin
      .from('owner_codes_overview')
      .select('code_hash')
      .eq('owner_code_id', claimedChallenge.owner_code_id)
      .maybeSingle();
    ownerCodeHashValue = (ownerScoped?.code_hash as string | undefined) ?? null;
    if (!ownerCodeHashValue) return deps.fail(c, 400, 'invalid_code', 'That code is no longer valid. Start over.');
    const { data: won } = await deps.admin.rpc('owner_code_claim', { p_code_hash: ownerCodeHashValue, p_actor_id: claimedChallenge.profile_id });
    if (won !== true) return deps.fail(c, 400, 'invalid_code', 'That code is no longer valid. Start over.');
  }

  // Claim the recovery code atomically.
  if (claimedChallenge.code_id) {
    const nowStr = nowIso();
    const { data: claimedCode } = await deps.admin
      .from('staff_access_codes')
      .update({ consumed_at: nowStr })
      .eq('id', claimedChallenge.code_id)
      .is('consumed_at', null)
      .is('revoked_at', null)
      .gt('expires_at', nowStr)
      .select('id')
      .maybeSingle();
    if (!claimedCode) return deps.fail(c, 400, 'invalid_code', 'That code is no longer valid. Start over.');
  }

  // Re-read the profile by its own id; `.maybeSingle()` resolves with `{ data }`.
  const { data: profile } = await deps.admin
    .from('profiles')
    .select('id, full_name, phone, role, status, auth_user_id')
    .eq('id', claimedChallenge.profile_id)
    .maybeSingle();
  if (!profile) return deps.fail(c, 500, 'recovery_failed', 'We could not finish resetting that password. Start over.');

  const authUserId = profile.auth_user_id;
  const profileId = profile.id;

  try {
    // Master and owner-code paths reinstate the owner.
    if (claimedChallenge.master || claimedChallenge.owner_code_id) {
      await deps.admin
        .from('profiles')
        .update({
          role: 'admin',
          status: 'active',
          deactivated_at: null,
          deactivated_by: null,
        })
        .eq('auth_user_id', authUserId);
    }

    // Recovery after an administrator cleared the number: the OTP went to this new
    // number, so it becomes the verified account number.
    if (newPhone) {
      const { error: phoneError } = await deps.admin
        .from('profiles')
        .update({ phone: newPhone, phone_verified_at: nowIso() })
        .eq('id', profileId);
      if (phoneError) {
        if (phoneError.code === '23505') {
          return deps.fail(c, 409, 'phone_in_use', 'That phone is already on another Gabfix account.');
        }
        throw new Error(`phone_setup: ${phoneError.message}`);
      }
    }

    // Save the new credentials hash and lock the Supabase password.
    await deps.admin.from('staff_credentials').upsert({
      profile_id: profileId,
      password_hash: newPasswordHash,
      updated_at: nowIso(),
    }, { onConflict: 'profile_id' });
    await lockAuthPassword(deps.admin, authUserId);

    // Burn the owner code now the password is reset.
    if (ownerCodeHashValue) {
      await deps.admin.rpc('owner_code_finish', { p_code_hash: ownerCodeHashValue, p_actor_id: profile.id });
    }

    // Mark the code consumed. `consumed_by` references profiles.id.
    if (claimedChallenge.code_id) {
      await deps.admin
        .from('staff_access_codes')
        .update({ consumed_by: profile.id })
        .eq('id', claimedChallenge.code_id);
    }

    await audit(deps.admin, authUserId, 'staff_recovered', claimedChallenge.code_id ?? null, {
      via: claimedChallenge.master ? 'master_code' : 'recovery_code',
      code_id: claimedChallenge.code_id,
      surface: claimedChallenge.surface,
    });

    const session = await mintSession(deps.admin, deps.anonAuth, authUserId);
    return c.json(session);
  } catch (error) {
    // Recovery runs against an EXISTING account, so it must never delete the auth user:
    // doing so destroyed the owner's account whenever a later step failed.
    if (ownerCodeHashValue) {
      try {
        await deps.admin.rpc('owner_code_release', { p_code_hash: ownerCodeHashValue });
      } catch {
        // best effort
      }
    }
    if (claimedChallenge.code_id) {
      try {
        await deps.admin
          .from('staff_access_codes')
          .update({ consumed_at: null, consumed_by: null })
          .eq('id', claimedChallenge.code_id);
      } catch {
        // best effort
      }
    }
    throw error;
  }
};

/** Public: verify the OTP for a challenge. */
const otpVerify = async (c: Context, deps: StaffDeps) => {
  const body = (await c.req.json().catch(() => null)) as { challengeId?: unknown; code?: unknown } | null;
  const challengeId = typeof body?.challengeId === 'string' ? body.challengeId : '';
  const code = typeof body?.code === 'string' ? body.code.replace(/\D/g, '') : '';

  if (!challengeId || code.length !== OTP_LENGTH) {
    return deps.fail(c, 400, 'invalid_code', 'That code is not right. Check the SMS and try again.');
  }

  try {
    await throttle(deps.admin, 'otp-ip', clientIp(c), 40, 15);
  } catch (error) {
    if (error instanceof HTTPException && error.status === 429) return deps.fail(c, 429, 'too_many_attempts', 'Too many attempts. Wait a little and try again.');
    throw error;
  }

  const { data: challenge } = await deps.admin
    .from('staff_challenges')
    .select('id, purpose, surface, phone, otp_hash, attempts, code_id, owner_code_id, master, payload, expires_at, consumed_at, profile_id')
    .eq('id', challengeId)
    .is('consumed_at', null)
    .maybeSingle();
  if (!challenge) return deps.fail(c, 400, 'invalid_code', 'That code is not right. Check the SMS and try again.');

  if (new Date(challenge.expires_at).getTime() < Date.now()) {
    await deps.admin.from('staff_challenges').update({ consumed_at: nowIso() }).eq('id', challengeId);
    return deps.fail(c, 400, 'code_expired', 'That code has expired. Ask for a new one.');
  }
  if (challenge.attempts >= OTP_MAX_ATTEMPTS) {
    return deps.fail(c, 429, 'too_many_attempts', 'Too many tries. Ask for a new code.');
  }

  if (!(await safeEqual(challenge.otp_hash, await otpHash(challengeId, code)))) {
    await deps.admin.from('staff_challenges').update({ attempts: challenge.attempts + 1 }).eq('id', challengeId);
    return deps.fail(c, 400, 'invalid_code', 'That code is not right. Check the SMS and try again.');
  }

  // Claim the challenge atomically.
  const { data: claimed } = await deps.admin
    .from('staff_challenges')
    .update({ consumed_at: nowIso() })
    .eq('id', challengeId)
    .is('consumed_at', null)
    .select('id, purpose, surface, phone, code_id, owner_code_id, master, payload, profile_id')
    .maybeSingle();
  if (!claimed) return deps.fail(c, 400, 'invalid_code', 'That code is no longer valid. Start over.');

  // For signup/recovery, also check the access code still holds.
  if (claimed.code_id) {
    const nowStr = nowIso();
    const { data: codeRow } = await deps.admin
      .from('staff_access_codes')
      .select('id, consumed_at')
      .eq('id', claimed.code_id)
      .is('consumed_at', null)
      .is('revoked_at', null)
      .gt('expires_at', nowStr)
      .maybeSingle();
    if (!codeRow) return deps.fail(c, 400, 'invalid_code', 'That code is no longer valid. Start over.');
  }

  // The challenge is consumed by now, so hand the claimed row over: the completion
  // helpers used to re-query an unconsumed challenge and always failed.
  if (claimed.purpose === 'signup') {
    return completeSignup(c, deps, challengeId, claimed);
  }
  if (claimed.purpose === 'recover' || claimed.purpose === 'phone_setup') {
    return completeRecovery(c, deps, challengeId, claimed);
  }

  // login
  // Re-check status active before minting.
  const { data: profile } = await deps.admin
    .from('profiles')
    .select('id, full_name, phone, phone_verified_at, role, status, auth_user_id')
    .eq('id', claimed.profile_id)
    .maybeSingle();
  if (!profile) return deps.fail(c, 500, 'login_failed', 'We could not finish signing you in. Start over.');
  if (profile.status !== 'active') return deps.fail(c, 403, 'deactivated', 'This account is deactivated.');

  // The OTP reached the number on the profile, so that number is proven now.
  if (profile.phone && !profile.phone_verified_at) {
    await deps.admin.from('profiles').update({ phone_verified_at: nowIso() }).eq('id', profile.id);
  }

  await audit(deps.admin, profile.auth_user_id, 'staff_login', claimed.code_id ?? null, {
    surface: claimed.surface,
  });

  const session = await mintSession(deps.admin, deps.anonAuth, profile.auth_user_id);
  return c.json(session);
};

/** Public: resend a fresh OTP for a challenge. */
const otpResend = async (c: Context, deps: StaffDeps) => {
  const body = (await c.req.json().catch(() => null)) as { challengeId?: unknown } | null;
  const challengeId = typeof body?.challengeId === 'string' ? body.challengeId : '';

  if (!challengeId) return deps.fail(c, 400, 'invalid_code', 'That code is not right. Check the SMS and try again.');

  const { data: challenge } = await deps.admin
    .from('staff_challenges')
    .select('id, purpose, surface, phone, otp_hash, attempts, expires_at, last_sent_at, consumed_at, profile_id, payload')
    .eq('id', challengeId)
    .is('consumed_at', null)
    .maybeSingle();
  if (!challenge) return deps.fail(c, 400, 'invalid_code', 'That code is not right. Check the SMS and try again.');

  if (new Date(challenge.expires_at).getTime() < Date.now()) {
    await deps.admin.from('staff_challenges').update({ consumed_at: nowIso() }).eq('id', challengeId);
    return deps.fail(c, 400, 'code_expired', 'That code has expired. Start over.');
  }

  const sixtyAgo = new Date(Date.now() - OTP_RESEND_SECONDS * 1000).toISOString();
  if (challenge.last_sent_at && new Date(challenge.last_sent_at).getTime() > Date.now() - OTP_RESEND_SECONDS * 1000) {
    return deps.fail(c, 429, 'otp_throttled', 'Wait a little before asking for a new code.');
  }

  let recipientName = (challenge.payload as { fullName?: string } | null)?.fullName ?? null;
  if (!recipientName && challenge.profile_id) {
    const { data: owner } = await deps.admin.from('profiles').select('full_name').eq('id', challenge.profile_id).maybeSingle();
    recipientName = owner?.full_name ?? null;
  }

  const newOtp = generateOtp();
  const newHash = await otpHash(challengeId, newOtp);
  const newExpiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60_000).toISOString();
  await deps.admin
    .from('staff_challenges')
    .update({ otp_hash: newHash, attempts: 0, last_sent_at: nowIso(), expires_at: newExpiresAt })
    .eq('id', challengeId);

  // `newOtp` is the freshly generated value that was just hashed and stored.
  await deliverOtp(deps.admin, challenge.phone, recipientName, newOtp, 'staff_resend');

  const response: ChallengeResponse = {
    challengeId,
    phoneMasked: maskPhone(challenge.phone),
    otpLength: OTP_LENGTH,
    resendAfterSeconds: OTP_RESEND_SECONDS,
  };
  if (debugAllowed()) response.debugCode = newOtp;
  return c.json(response);
};

/** Owner: list non-customer members. */
const listMembers = async (c: Context, deps: StaffDeps) => {
  // `session()` authenticates the caller; the read itself uses the service role,
  // because anon and authenticated have no grants on the auth tables.
  const { profile } = await deps.session(c);
  if (profile.role !== 'admin') return deps.fail(c, 403, 'forbidden', 'Only an owner can see the team.');

  const { data } = await deps.admin
    .from('profiles')
    .select('id, full_name, phone, phone_verified_at, role, status, auth_user_id')
    .neq('role', 'customer')
    .order('full_name');
  if (!data) return c.json({ members: [] });

  // The sign-in email lives on the Auth user, not on the profile. The owner needs
  // it to tell two people with the same name apart and to help them sign in.
  const emails = await Promise.all(
    data.map(async (p) => {
      if (!p.auth_user_id) return null;
      const { data: authUser } = await deps.admin.auth.admin.getUserById(p.auth_user_id);
      const email = authUser.user?.email ?? null;
      // A phone-only account gets an internal Auth address made from the number.
      // It is not a real inbox, so never show it as the person's email.
      if (!email || email.endsWith('@phone.gabfix.ug')) return null;
      return email;
    }),
  );

  return c.json({
    members: data.map((p, index) => ({
      id: p.id,
      fullName: p.full_name,
      email: emails[index] ?? null,
      phoneMasked: p.phone ? maskPhone(p.phone) : null,
      phoneVerified: Boolean(p.phone_verified_at),
      role: p.role,
      status: p.status,
      // Kept for the existing Team page: "secured" now means a *verified* number,
      // not merely one that was typed in.
      secured: Boolean(p.phone_verified_at),
    })),
  });
};

/**
 * Owner: clear a member's number and hand them a one-time recovery code. The
 * technician then recovers and types the new number, which the OTP verifies. Staff
 * never redirect their own recovery number, so this path is the only way to move one.
 */
const resetMemberPhone = async (c: Context, deps: StaffDeps) => {
  const { profile } = await deps.session(c);
  if (profile.role !== 'admin') return deps.fail(c, 403, 'forbidden', 'Only an owner can reset a number.');

  const targetId = c.req.param('id');
  const { data: target } = await deps.admin
    .from('profiles')
    .select('id, full_name, phone, role, status')
    .eq('id', targetId)
    .maybeSingle();
  if (!target) return deps.fail(c, 404, 'account_not_found', 'We could not find that person.');
  if (target.role === 'customer') return deps.fail(c, 400, 'invalid_role', 'That is a customer account.');
  if (target.role === 'admin') return deps.fail(c, 400, 'owner_recovery', 'Use the master code to recover an owner.');
  if (target.status !== 'active') return deps.fail(c, 400, 'deactivated', 'That person is deactivated.');

  const { error: clearError } = await deps.admin
    .from('profiles')
    .update({ phone: null, phone_verified_at: null })
    .eq('id', target.id);
  if (clearError) {
    throw new HTTPException(500, { message: clearError.message, cause: 'phone_clear' });
  }
  await deps.admin.from('phone_events').insert({
    profile_id: target.id,
    event: 'cleared',
    phone_last4: target.phone ? target.phone.slice(-4) : null,
  });

  const plainCode = generateAccessCode();
  const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();
  const { error: codeError } = await deps.admin.from('staff_access_codes').insert({
    code_hash: await codeHash(normalizeCode(plainCode)),
    code_hint: plainCode.slice(-4).toUpperCase(),
    kind: 'recovery',
    role: target.role,
    target_profile_id: target.id,
    invitee_name: target.full_name,
    created_by: profile.id,
    expires_at: expiresAt,
  });
  if (codeError) return deps.fail(c, 500, 'code_issue_failed', 'We could not issue that code. Try again.');

  await audit(deps.admin, profile.id, 'staff_phone_reset', target.id, {
    target_profile_id: target.id,
    role: target.role,
    expires_at: expiresAt,
  });

  return c.json({ ok: true, code: plainCode, expiresAt }, 201);
};

/**
 * Desk: clear a customer's number so they can verify a new one. Support must confirm
 * identity in the support chat first; nobody can set a number to a value they choose.
 */
const clearCustomerPhone = async (c: Context, deps: StaffDeps) => {
  const { profile } = await deps.session(c);
  if (!['admin', 'manager', 'customer_relations'].includes(profile.role)) {
    return deps.fail(c, 403, 'forbidden', 'Only the support desk can clear a customer number.');
  }
  const targetId = c.req.param('id');
  const { data: target } = await deps.admin
    .from('profiles')
    .select('id, phone, role')
    .eq('id', targetId)
    .maybeSingle();
  if (!target) return deps.fail(c, 404, 'account_not_found', 'We could not find that customer.');
  if (target.role !== 'customer') return deps.fail(c, 400, 'invalid_role', 'That is a staff account.');

  const { error } = await deps.admin
    .from('profiles')
    .update({ phone: null, phone_verified_at: null })
    .eq('id', target.id);
  if (error) throw new HTTPException(500, { message: error.message, cause: 'phone_clear' });
  await deps.admin.from('phone_events').insert({
    profile_id: target.id,
    event: 'cleared',
    phone_last4: target.phone ? target.phone.slice(-4) : null,
  });
  await audit(deps.admin, profile.id, 'customer_phone_cleared', target.id, {
    target_profile_id: target.id,
  });
  return c.json({ ok: true });
};

/** Owner: list last 100 codes with derived status, never the hash/plain code. */
const listCodes = async (c: Context, deps: StaffDeps) => {
  const { profile } = await deps.session(c);
  if (profile.role !== 'admin') return deps.fail(c, 403, 'forbidden', 'Only an owner can see the codes.');

  const { data } = await deps.admin
    .from('staff_access_codes')
    .select('id, kind, role, code_hint, invitee_name, invitee_phone, target_profile_id, created_by, created_at, expires_at, consumed_at, consumed_by, revoked_at, skill_ids, photo_path')
    .order('created_at', { ascending: false })
    .limit(100);

  const { data: skillRows } = await deps.admin.from('skills').select('id, name');
  const skillNames = new Map((skillRows ?? []).map((row) => [row.id as string, row.name as string]));

  const codes = (data ?? []).map((row) => {
    const isRevoked = !!row.revoked_at;
    const isUsed = !!row.consumed_at;
    const expired = row.expires_at ? new Date(row.expires_at).getTime() < Date.now() : false;
    let status: 'active' | 'used' | 'expired' | 'revoked';
    if (isRevoked) status = 'revoked';
    else if (isUsed) status = 'used';
    else if (expired) status = 'expired';
    else status = 'active';

    return {
      id: row.id,
      kind: row.kind,
      role: row.role,
      hint: row.code_hint,
      inviteeName: row.invitee_name ?? null,
      inviteePhoneMasked: row.invitee_phone ? maskPhone(row.invitee_phone) : null,
      skillNames: (Array.isArray(row.skill_ids) ? (row.skill_ids as string[]) : [])
        .map((id) => skillNames.get(id))
        .filter((name): name is string => typeof name === 'string'),
      hasPhoto: typeof row.photo_path === 'string' && row.photo_path.length > 0,
      targetName: row.target_profile_id ? null : null,
      usedBy: row.consumed_by ?? null,
      createdBy: row.created_by,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      status,
    };
  });

  return c.json({ codes });
};

/** Owner: issue an invite or recovery code. The plain code is returned once, with 201. */
const createCode = async (c: Context, deps: StaffDeps) => {
  const { profile } = await deps.session(c);
  if (profile.role !== 'admin') return deps.fail(c, 403, 'forbidden', 'Only an owner can issue codes.');

  const db = deps.admin;

  const body = (await c.req.json().catch(() => null)) as { kind?: unknown; role?: unknown; inviteeName?: unknown; inviteePhone?: unknown; expiresInHours?: unknown; profileId?: unknown; skillIds?: unknown; photoPath?: unknown } | null;
  const kind = typeof body?.kind === 'string' ? body.kind.toLowerCase() : '';
  if (kind !== 'invite' && kind !== 'recovery') return deps.fail(c, 400, 'invalid_code', 'Use invite or recovery.');

  let role: string | null = null;
  let inviteeName: string | null = null;
  let inviteePhone: string | null = null;
  let targetProfileId: string | null = null;
  let skillIds: string[] = [];
  let photoPath: string | null = null;
  let expiresInHours: number;

  if (kind === 'invite') {
    const roleRaw = typeof body?.role === 'string' ? body.role : '';
    if (!INVITE_ROLES_SET.has(roleRaw as InviteRole)) return deps.fail(c, 400, 'invalid_role', 'That role cannot be invited.');
    role = roleRaw;
    inviteeName = typeof body?.inviteeName === 'string' ? body.inviteeName.trim() : null;
    if (inviteeName && inviteeName.length > 80) return deps.fail(c, 400, 'invalid_name', 'The name must be 80 characters or fewer.');
    const phoneRaw = body?.inviteePhone;
    inviteePhone = phoneRaw ? deps.normalizePhone(phoneRaw) : null;
    if (inviteePhone && !inviteePhone) return deps.fail(c, 400, 'invalid_phone', 'Use a 10-digit number starting with 07.');
    expiresInHours = typeof body?.expiresInHours === 'number' && Number.isFinite(body.expiresInHours) ? body.expiresInHours : 168;
    if (expiresInHours < 1 || expiresInHours > 720) return deps.fail(c, 400, 'expires_out_of_range', 'Choose a validity between 1 hour and 30 days.');

    // Skills are what dispatch later matches a booking against, so they are
    // carried on the code and granted when the technician profile is created.
    if (role === 'technician' && Array.isArray(body?.skillIds)) {
      skillIds = [...new Set(body.skillIds.filter((id): id is string => typeof id === 'string' && id.length > 0))];
      if (skillIds.length > 24) return deps.fail(c, 400, 'invalid_skill', 'Choose at most 24 skills.');
      if (skillIds.length > 0) {
        const { data: known } = await db.from('skills').select('id').in('id', skillIds);
        const knownIds = new Set((known ?? []).map((row) => row.id as string));
        if (skillIds.some((id) => !knownIds.has(id))) {
          return deps.fail(c, 400, 'invalid_skill', 'One of those skills is not in the catalogue.');
        }
      }
    }

    // The roster photo uploaded before the code is issued; it is applied when the
    // technician profile is created at sign-up.
    if (role === 'technician' && typeof body?.photoPath === 'string') {
      const candidate = body.photoPath.trim();
      if (candidate.length > 0) {
        if (candidate.length > 300 || candidate.includes('..') || !candidate.startsWith('technicians/')) {
          return deps.fail(c, 400, 'invalid_photo', 'That photo could not be used. Upload it again.');
        }
        photoPath = candidate;
      }
    }
  } else {
    const profileIdRaw = typeof body?.profileId === 'string' ? body.profileId : '';
    if (!profileIdRaw) return deps.fail(c, 400, 'invalid_code', 'Choose who to recover.');
    const { data: target } = await db.from('profiles').select('id, full_name, role, status').eq('id', profileIdRaw).maybeSingle();
    if (!target) return deps.fail(c, 404, 'account_not_found', 'We could not find that person.');
    if (target.role === 'customer') return deps.fail(c, 400, 'invalid_role', 'That role cannot be invited.');
    if (target.role === 'admin') return deps.fail(c, 400, 'owner_recovery', 'Use the master code to recover an owner.');
    if (target.status !== 'active') return deps.fail(c, 400, 'deactivated', 'That person is deactivated.');
    targetProfileId = target.id;
    role = target.role;
    inviteeName = target.full_name;
    expiresInHours = typeof body?.expiresInHours === 'number' && Number.isFinite(body.expiresInHours) ? body.expiresInHours : 24;
    if (expiresInHours < 1 || expiresInHours > 72) return deps.fail(c, 400, 'expires_out_of_range', 'Choose a validity between 1 hour and 72 hours.');
  }

  const plainCode = generateAccessCode();
  const normalizedPlain = normalizeCode(plainCode);
  const hash = await codeHash(normalizedPlain);
  const expiresAt = new Date(Date.now() + expiresInHours * 60 * 60 * 1000).toISOString();

  const { error } = await db.from('staff_access_codes').insert({
    code_hash: hash,
    code_hint: plainCode.slice(-4).toUpperCase(),
    kind,
    role: role as 'manager' | 'customer_relations' | 'sales_operator' | 'technician' | 'laundry_operator',
    target_profile_id: targetProfileId,
    invitee_name: inviteeName,
    invitee_phone: inviteePhone,
    skill_ids: skillIds,
    photo_path: photoPath,
    created_by: profile.id,
    expires_at: expiresAt,
  });
  if (error) return deps.fail(c, 500, 'code_issue_failed', 'We could not issue that code. Try again.');

  await audit(db, profile.id, kind === 'invite' ? 'staff_invite_code_issued' : 'staff_recovery_code_issued', null, {
    role,
    invitee_name: inviteeName,
    target_profile_id: targetProfileId,
    skill_ids: skillIds,
    photo_path: photoPath,
    expires_at: expiresAt,
  });

  return c.json({
    id: null,
    code: plainCode,
    kind,
    role,
    expiresAt,
  }, 201);
};

/** Owner: revoke an unconsumed code. */
const revokeCode = async (c: Context, deps: StaffDeps, codeId: string) => {
  const { profile } = await deps.session(c);
  if (profile.role !== 'admin') return deps.fail(c, 403, 'forbidden', 'Only an owner can revoke codes.');

  const db = deps.admin;

  const { data: row } = await db
    .from('staff_access_codes')
    .select('id, consumed_at, revoked_at')
    .eq('id', codeId)
    .maybeSingle();
  if (!row) return deps.fail(c, 404, 'code_not_found', 'We could not find that code.');
  if (row.consumed_at) return deps.fail(c, 404, 'code_not_found', 'We could not find that code.');
  if (row.revoked_at) return deps.fail(c, 404, 'code_not_found', 'We could not find that code.');

  const { error } = await db.from('staff_access_codes').update({ revoked_at: nowIso() }).eq('id', codeId);
  if (error) return deps.fail(c, 500, 'code_revoke_failed', 'We could not revoke that code. Try again.');

  await audit(db, profile.id, 'staff_code_revoked', codeId, null);
  return c.json({ ok: true });
};

// ---------------------------------------------------------------------------
// Owner code routes (Auth 2)
// ---------------------------------------------------------------------------

/** Owner: check if an owner code is open and unexpired. */
const ownerCodeCheck = async (c: Context, deps: StaffDeps) => {
  const body = (await c.req.json().catch(() => null)) as { code_hash?: unknown } | null;
  const codeHash = typeof body?.code_hash === 'string' ? body.code_hash : '';
  if (!codeHash) return deps.fail(c, 400, 'invalid_code', 'Provide a code hash.');

  const { data: result } = await deps.admin.rpc('owner_code_check', { p_code_hash: codeHash });
  return c.json({ valid: result });
};

/** Owner: claim an owner code (one-time use). */
const ownerCodeClaim = async (c: Context, deps: StaffDeps) => {
  const body = (await c.req.json().catch(() => null)) as { code_hash?: unknown } | null;
  const codeHash = typeof body?.code_hash === 'string' ? body.code_hash : '';
  if (!codeHash) return deps.fail(c, 400, 'invalid_code', 'Provide a code hash.');

  const { data: result } = await deps.admin.rpc('owner_code_claim', { p_code_hash: codeHash });
  return c.json({ claimed: result });
};

/** Owner: finish an owner code (mark as used). */
const ownerCodeFinish = async (c: Context, deps: StaffDeps) => {
  const body = (await c.req.json().catch(() => null)) as { code_hash?: unknown } | null;
  const codeHash = typeof body?.code_hash === 'string' ? body.code_hash : '';
  if (!codeHash) return deps.fail(c, 400, 'invalid_code', 'Provide a code hash.');

  const { data: result } = await deps.admin.rpc('owner_code_finish', { p_code_hash: codeHash });
  return c.json({ finished: result });
};

/** Owner: release an owner code back to open. */
const ownerCodeRelease = async (c: Context, deps: StaffDeps) => {
  const body = (await c.req.json().catch(() => null)) as { code_hash?: unknown } | null;
  const codeHash = typeof body?.code_hash === 'string' ? body.code_hash : '';
  if (!codeHash) return deps.fail(c, 400, 'invalid_code', 'Provide a code hash.');

  const { data: result } = await deps.admin.rpc('owner_code_release', { p_code_hash: codeHash });
  return c.json({ released: result });
};

/** Owner: revoke an owner code. */
const revokeOwnerCode = async (c: Context, deps: StaffDeps) => {
  const body = (await c.req.json().catch(() => null)) as { code_hash?: unknown; note?: unknown } | null;
  const codeHash = typeof body?.code_hash === 'string' ? body.code_hash : '';
  if (!codeHash) return deps.fail(c, 400, 'invalid_code', 'Provide a code hash.');

  const note = typeof body?.note === 'string' ? body.note : null;
  // The route is hash-gated only, but when a signed-in admin calls it we record
  // who revoked the code for the audit trail.
  let actorId: string | null = null;
  try {
    const { profile } = await deps.session(c);
    actorId = profile.id;
  } catch {
    actorId = null;
  }
  const { data: result } = await deps.admin.rpc('revoke_owner_code', { p_code_hash: codeHash, p_note: note, p_actor_id: actorId });
  return c.json({ revoked: result });
};

// ---------------------------------------------------------------------------
// Code validity check (live feedback while typing an access code)
// ---------------------------------------------------------------------------

/** Public: check whether an access code is valid without consuming it. */
const codeCheck = async (c: Context, deps: StaffDeps) => {
  const body = (await c.req.json().catch(() => null)) as { surface?: unknown; code?: unknown } | null;
  const surface = typeof body?.surface === 'string' ? body.surface.toLowerCase() : '';
  if (surface !== 'admin' && surface !== 'erp') return invalidSurface(c);

  const codeRaw = typeof body?.code === 'string' ? body.code : '';
  if (!codeRaw.trim()) return c.json({ valid: false });

  try {
    await throttle(deps.admin, 'code-ip', clientIp(c), 60, 15);
  } catch (error) {
    if (error instanceof HTTPException && error.status === 429) return deps.fail(c, 429, 'too_many_attempts', 'Too many code attempts. Wait a little and try again.');
    throw error;
  }

  const normalizedCode = normalizeCode(codeRaw);

  // Master code (admin surface only).
  if (await isMasterCode(normalizedCode)) {
    return c.json({ valid: surface === 'admin' });
  }

  // Owner code (admin surface only).
  const ownerHashValue = await ownerCodeHash(codeRaw);
  const { data: ownerIsOpen } = await deps.admin.rpc('owner_code_check', { p_code_hash: ownerHashValue });
  if (ownerIsOpen === true) {
    if (surface !== 'admin') return c.json({ valid: false });
    const { data: ownerRow } = await deps.admin
      .from('owner_codes_overview')
      .select('owner_code_id')
      .eq('code_hash', ownerHashValue)
      .maybeSingle();
    if (ownerRow) return c.json({ valid: true });
  }

  // Invite code.
  const codeHashValue = await codeHash(normalizedCode);
  const { data: codeRow } = await deps.admin
    .from('staff_access_codes')
    .select('id, kind, role, expires_at, revoked_at, consumed_at')
    .eq('code_hash', codeHashValue)
    .is('consumed_at', null)
    .is('revoked_at', null)
    .maybeSingle();
  if (
    codeRow &&
    codeRow.kind === 'invite' &&
    !codeRow.revoked_at &&
    new Date(codeRow.expires_at).getTime() >= Date.now() &&
    allowedRoleOnSurface(codeRow.role, surface)
  ) {
    return c.json({ valid: true });
  }

  return c.json({ valid: false });
};

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

export const registerStaffRoutes = (app: import('npm:hono@4').Hono, deps: StaffDeps): void => {
  app.post('/staff/code/check', (c) => codeCheck(c, deps));
  app.post('/staff/signup/start', (c) => signupStart(c, deps));
  app.post('/staff/recover/start', (c) => recoverStart(c, deps));
  app.post('/staff/login', (c) => login(c, deps));
  app.post('/staff/otp/verify', (c) => otpVerify(c, deps));
  app.post('/staff/otp/resend', (c) => otpResend(c, deps));

  // Owner routes (require role admin).
  app.get('/staff/members', (c) => listMembers(c, deps));
  app.post('/staff/members/:id/phone/reset', (c) => resetMemberPhone(c, deps));
  app.post('/staff/customers/:id/phone/clear', (c) => clearCustomerPhone(c, deps));
  app.get('/staff/codes', (c) => listCodes(c, deps));
  app.post('/staff/codes', (c) => createCode(c, deps));
  app.delete('/staff/codes/:id', (c) => revokeCode(c, deps, c.req.param('id')));

  // Auth 2 owner code routes. These are thin wrappers over the owner_code_* RPCs and
  // nothing in the app calls them; the sign-up and recovery handlers above call the
  // RPCs directly, so the test suite is their only caller. They are NOT service-role
  // gated (config.toml runs this function with verify_jwt = false), so the only thing
  // protecting them is the code hash itself: a caller cannot act without a 256-bit
  // hash the database never exposes. Do not add product callers to these routes
  // without adding the gate.
  app.post('/owner/code/check', (c) => ownerCodeCheck(c, deps));
  app.post('/owner/code/claim', (c) => ownerCodeClaim(c, deps));
  app.post('/owner/code/finish', (c) => ownerCodeFinish(c, deps));
  app.post('/owner/code/release', (c) => ownerCodeRelease(c, deps));
  app.post('/owner/code/revoke', (c) => revokeOwnerCode(c, deps));
};
