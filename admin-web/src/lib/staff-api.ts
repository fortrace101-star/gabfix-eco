import { supabase } from './supabase';

/**
 * Client for the staff access routes on the `api` edge function.
 *
 * Public calls (sign-in, sign-up, recovery, OTP) authenticate with the anon key as
 * both `apikey` and bearer. Owner calls send the signed-in session token instead.
 * Every failure arrives as `{ error: { code, message } }`.
 */

const SUPABASE_URL =
  (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ||
  'https://qdnlclphbnsddnixqnkv.supabase.co';
const SUPABASE_ANON_KEY =
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ||
  'sb_publishable_7yu15XAJUWBz8ch1hV2nkw_RGA48PQw';

export const staffApiBase = `${SUPABASE_URL.replace(/\/$/, '')}/functions/v1/api`;

export type Challenge = {
  challengeId: string;
  phoneMasked: string;
  otpLength: number;
  resendAfterSeconds: number;
  /** Present only when the function runs in echo mode (local stack). */
  debugCode?: string;
};

export type StaffSession = {
  accessToken: string;
  refreshToken: string;
  user: { id: string; name: string; email?: string; phone?: string; role: string };
};

export type TeamMember = {
  id: string;
  fullName: string;
  /** Sign-in email from the Auth user; null when the account has none. */
  email?: string | null;
  phoneMasked: string | null;
  /** True only when the owner proved the number by SMS. */
  phoneVerified: boolean;
  role: string;
  status: string;
  /** Kept for older callers: now means the number is verified, not merely present. */
  secured: boolean;
};

export type AccessCode = {
  id: string;
  kind: 'invite' | 'recovery';
  role: string;
  /** Last four characters, so a code can be recognised in the list. */
  hint: string;
  inviteeName: string | null;
  inviteePhoneMasked: string | null;
  /** Technician skills granted when this invite is redeemed (absent before the skills release). */
  skillNames?: string[];
  /** True when a roster photo was attached to the invite. */
  hasPhoto?: boolean;
  targetName: string | null;
  usedBy: string | null;
  createdBy: string;
  createdAt: string;
  expiresAt: string;
  status: 'active' | 'used' | 'expired' | 'revoked';
};

export type CreatedCode = {
  id: string | null;
  code: string;
  kind: 'invite' | 'recovery';
  role: string;
  expiresAt: string;
};

export class StaffApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'StaffApiError';
  }
}

type Method = 'GET' | 'POST' | 'DELETE';

async function request<T>(
  path: string,
  options: { method?: Method; body?: unknown; token?: string } = {},
): Promise<T> {
  const { method = options.body === undefined ? 'GET' : 'POST', body, token } = options;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  } else {
    headers.apikey = SUPABASE_ANON_KEY;
    headers.Authorization = `Bearer ${SUPABASE_ANON_KEY}`;
  }

  let response: Response;
  try {
    response = await fetch(`${staffApiBase}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new StaffApiError('network_error', 'The server did not answer. Check your connection.', 0);
  }

  const payload = (await response.json().catch(() => null)) as
    | { error?: { code?: string; message?: string } }
    | null;

  if (!response.ok) {
    throw new StaffApiError(
      payload?.error?.code ?? 'request_failed',
      payload?.error?.message ?? `Request failed (${response.status}).`,
      response.status,
    );
  }
  return payload as T;
}

async function ownerToken(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new StaffApiError('no_session', 'Sign in again to continue.', 401);
  return token;
}

export const staffApi = {
  signIn: (email: string, password: string) =>
    request<Challenge>('/staff/login', { body: { surface: 'admin', email: email.trim(), password } }),

  checkCode: (code: string) =>
    request<{ valid: boolean }>('/staff/code/check', { body: { surface: 'admin', code } }),

  signUp: (input: { code: string; fullName: string; email: string; phone: string; password: string }) =>
    request<Challenge>('/staff/signup/start', { body: { surface: 'admin', ...input } }),

  recover: (input: { code: string; email: string; newPassword: string }) =>
    request<Challenge>('/staff/recover/start', { body: { surface: 'admin', ...input } }),

  verifyOtp: (challengeId: string, code: string) =>
    request<StaffSession>('/staff/otp/verify', { body: { challengeId, code } }),

  resendOtp: (challengeId: string) =>
    request<Challenge>('/staff/otp/resend', { body: { challengeId } }),

  members: async () => {
    const token = await ownerToken();
    return request<{ members: TeamMember[] }>('/staff/members', { token });
  },

  codes: async () => {
    const token = await ownerToken();
    return request<{ codes: AccessCode[] }>('/staff/codes', { token });
  },

  createInvite: async (input: {
    role: string;
    inviteeName?: string;
    inviteePhone?: string;
    expiresInHours?: number;
    /** Technician only: the skills the new profile starts with. */
    skillIds?: string[];
    /** Technician only: object path in the technician-photos bucket. */
    photoPath?: string;
  }) => {
    const token = await ownerToken();
    return request<CreatedCode>('/staff/codes', { body: { kind: 'invite', ...input }, token });
  },

  createRecovery: async (input: { profileId: string; expiresInHours?: number }) => {
    const token = await ownerToken();
    return request<CreatedCode>('/staff/codes', { body: { kind: 'recovery', ...input }, token });
  },

  revokeCode: async (id: string) => {
    const token = await ownerToken();
    return request<{ ok: true }>(`/staff/codes/${id}`, { method: 'DELETE', token });
  },

  /**
   * Owner: clear a member's number and hand them a one-time recovery code. They then
   * recover, type the new number, and the OTP verifies it. Staff never move a number
   * on their own, so this is the only way to replace a lost handset.
   */
  resetMemberPhone: async (id: string) => {
    const token = await ownerToken();
    return request<{ ok: true; code: string; expiresAt: string }>(
      `/staff/members/${encodeURIComponent(id)}/phone/reset`,
      { method: 'POST', token },
    );
  },

  /** Desk: clear a customer's number so they can verify a new one (never set one). */
  clearCustomerPhone: async (id: string) => {
    const token = await ownerToken();
    return request<{ ok: true }>(`/staff/customers/${encodeURIComponent(id)}/phone/clear`, {
      method: 'POST',
      token,
    });
  },

  /** Desk: ask the payment provider again and apply its answer to an open intent. */
  reconcilePaymentIntent: async (intentId: string) => {
    const token = await ownerToken();
    return request<{ intent: { id: string; status: string } }>(
      `/payments/intents/${encodeURIComponent(intentId)}/reconcile`,
      { method: 'POST', token },
    );
  },

  /** Desk: create a booking on behalf of a customer (S-1). Send customerId for an
   *  existing customer, or customerName + customerPhone to find/create an offline one. */
  createBooking: async (payload: {
    customerId?: string;
    customerName?: string;
    customerPhone?: string;
    serviceSlug: string;
    /** Size-based fixed pricing: item ids and quantities; the server prices them. */
    items?: {
      serviceId: string;
      quantity: number;
      options?: { optionId: string; quantity: number }[];
    }[];
    location: { street: string; area?: string };
    scheduledStart: string;
    notes?: string;
    details?: Record<string, unknown>;
  }) => {
    const token = await ownerToken();
    return request<{
      booking: { id: string; reference: string; status: string; total: number };
    }>('/bookings', { body: payload, token });
  },

  /** Desk: create (or fetch) a guest link for a booking. */
  createGuestLink: async (bookingId: string) => {
    const token = await ownerToken();
    return request<{
      guestLink: { token: string; path: string; url: string; expiresAt: string; reference: string };
    }>(
      `/bookings/${encodeURIComponent(bookingId)}/guest-link`,
      { method: 'POST', token },
    );
  },

  /** Desk: revoke the guest link for a booking. */
  revokeGuestLink: async (bookingId: string) => {
    const token = await ownerToken();
    return request<{ revoked: true }>(
      `/bookings/${encodeURIComponent(bookingId)}/guest-link`,
      { method: 'DELETE', token },
    );
  },
};
