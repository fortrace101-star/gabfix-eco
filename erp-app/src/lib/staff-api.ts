import { env } from './env';
import { supabase } from './supabase';

/**
 * Client for the staff access routes on the `api` edge function.
 *
 * Every public route sends the anon key as both `apikey` and bearer, exactly like
 * the other anonymous calls in this app. Owner routes send a real session token
 * instead. Errors arrive as `{ error: { code, message } }`.
 */

export type Surface = 'admin' | 'erp';

export type ChallengeResponse = {
  challengeId: string;
  phoneMasked: string;
  otpLength: number;
  resendAfterSeconds: number;
  /** Only present when the server runs in echo mode (local stack). */
  debugCode?: string;
};

export type StaffSession = {
  accessToken: string;
  refreshToken: string;
  user: { id: string; name: string; email?: string; phone?: string; role: string };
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

const apiBase = () => `${env.supabaseUrl.replace(/\/$/, '')}/functions/v1/api`;

async function request<T>(path: string, body: Record<string, unknown>, token?: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${apiBase()}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        apikey: env.supabaseAnonKey,
        Authorization: `Bearer ${token ?? env.supabaseAnonKey}`,
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new StaffApiError('network_error', 'The server did not answer. Check your connection and try again.', 0);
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

export const staffApi = {
  /** First factor. Returns a challenge, never tokens. */
  signIn: (email: string, password: string) =>
    request<ChallengeResponse>('/staff/login', { surface: 'erp', email: email.trim(), password }),

  signUp: (input: { code: string; fullName: string; email: string; phone: string; password: string }) =>
    request<ChallengeResponse>('/staff/signup/start', { surface: 'erp', ...input }),

  // `phone` is only used when an administrator has cleared the number: recovery then
  // sets the new one, and the OTP proves it.
  recover: (input: { code: string; email: string; newPassword: string; phone?: string }) =>
    request<ChallengeResponse>('/staff/recover/start', { surface: 'erp', ...input }),

  verifyOtp: (challengeId: string, code: string) =>
    request<StaffSession>('/staff/otp/verify', { challengeId, code }),

  resendOtp: (challengeId: string) => request<ChallengeResponse>('/staff/otp/resend', { challengeId }),

  // Owner-only routes. They send the signed-in Supabase session token, not the anon key.
  members: () => ownerRequest<{ members: TeamMember[] }>('/staff/members'),
  codes: () => ownerRequest<{ codes: AccessCode[] }>('/staff/codes'),
  createInvite: (input: {
    role: string;
    inviteeName?: string;
    inviteePhone?: string;
    expiresInHours?: number;
  }) =>
    ownerRequest<CreatedCode>('/staff/codes', {
      method: 'POST',
      body: { kind: 'invite', ...input },
    }),
  revokeCode: (id: string) =>
    ownerRequest<{ ok: true }>(`/staff/codes/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  resetMemberPhone: (id: string) =>
    ownerRequest<{ ok: true; code: string; expiresAt: string }>(
      `/staff/members/${encodeURIComponent(id)}/phone/reset`,
      { method: 'POST' },
    ),
};

export type TeamMember = {
  id: string;
  fullName: string;
  email?: string | null;
  phoneMasked: string | null;
  phoneVerified: boolean;
  role: string;
  status: string;
};

export type AccessCode = {
  id: string;
  kind: 'invite' | 'recovery';
  role: string;
  hint: string;
  inviteeName: string | null;
  inviteePhoneMasked: string | null;
  targetName: string | null;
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

async function ownerRequest<T>(
  path: string,
  options: { method?: 'GET' | 'POST' | 'DELETE'; body?: Record<string, unknown> } = {},
): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new StaffApiError('no_session', 'Sign in again to continue.', 401);
  const method = options.method ?? (options.body ? 'POST' : 'GET');
  let response: Response;
  try {
    response = await fetch(`${apiBase()}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        apikey: env.supabaseAnonKey,
        Authorization: `Bearer ${token}`,
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new StaffApiError('network_error', 'The server did not answer. Check your connection and try again.', 0);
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
