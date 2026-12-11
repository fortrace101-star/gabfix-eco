import { ApiError, apiRequest } from '@/lib/api/client';
import { hasApiBaseUrl } from '@/lib/config';

export type AuthUser = {
  id: string;
  name: string;
  phone?: string;
  /** False (or absent) until the owner answered an SMS code sent to the number. */
  phoneVerified?: boolean;
  email?: string;
};

export type AuthSession = {
  accessToken: string;
  refreshToken: string;
  user: AuthUser;
  needsPhone?: boolean;
  hasPassword?: boolean;
};

export type LoginPayload = { identifier: string; password: string };
export type RegisterPayload = {
  name: string;
  phone: string;
  email?: string;
  password: string;
};
export type OtpRequestPayload = { phone: string };
/** `debugCode` is only returned by the local backend while no SMS provider exists. */
export type OtpRequestResponse = {
  ok: true;
  otpLength?: number;
  resendAfterSeconds?: number;
  debugCode?: string;
};
export type OtpVerifyPayload = { phone: string; code: string };
export type RefreshResponse = { accessToken: string; refreshToken?: string };

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Auth endpoints. When EXPO_PUBLIC_API_BASE_URL is not set the app runs against the
 * local mock below so the onboarding flow stays usable without a backend.
 */

const API_BASE_URL_CANDIDATE = process.env.EXPO_PUBLIC_API_BASE_URL ?? '';
const _hasRealApiBaseUrl = API_BASE_URL_CANDIDATE.length > 0 && API_BASE_URL_CANDIDATE.includes('/functions/v1/api');
const hasMePhoneUrl = _hasRealApiBaseUrl;
export async function login(payload: LoginPayload): Promise<AuthSession> {
  if (!hasApiBaseUrl) {
    await delay(700);
    const phoneLike = /^\+?[0-9\s]+$/.test(payload.identifier.trim());
    return {
      accessToken: 'mock-access-token',
      refreshToken: 'mock-refresh-token',
      user: {
        id: 'mock-user',
        name: phoneLike ? 'Aisha' : payload.identifier.split('@')[0] || 'Aisha',
        phone: phoneLike ? payload.identifier : undefined,
        email: phoneLike ? undefined : payload.identifier,
      },
    };
  }
  return apiRequest<AuthSession>('/auth/login', {
    method: 'POST',
    body: payload,
    auth: false,
  });
}

/**
 * Exchange the Google ID token from the native/web OAuth flow for a Gabfix
 * session. The backend verifies the token with Supabase and returns the same
 * shape as `login`.
 */
export async function loginWithGoogle(idToken: string): Promise<AuthSession> {
  if (!hasApiBaseUrl) {
    await delay(700);
    return {
      accessToken: 'mock-access-token',
      refreshToken: 'mock-refresh-token',
      user: { id: 'mock-user', name: 'Google user' },
    };
  }
  return apiRequest<AuthSession>('/auth/google', {
    method: 'POST',
    body: { idToken },
    auth: false,
  });
}

export type GoogleCodePayload = { code: string; codeVerifier: string };

export async function exchangeGoogleCode(payload: GoogleCodePayload): Promise<AuthSession> {
  if (!hasApiBaseUrl) {
    await delay(700);
    return {
      accessToken: 'mock-access-token',
      refreshToken: 'mock-refresh-token',
      user: { id: 'mock-user', name: 'Google user' },
      needsPhone: true,
      hasPassword: false,
    };
  }
  return apiRequest<AuthSession>('/auth/google/exchange', {
    method: 'POST',
    body: payload,
    auth: false,
  });
}

export async function register(payload: RegisterPayload): Promise<{ ok: true }> {
  if (!hasApiBaseUrl) {
    await delay(700);
    return { ok: true };
  }
  return apiRequest<{ ok: true }>('/auth/register', {
    method: 'POST',
    body: payload,
    auth: false,
  });
}

export async function requestOtp(payload: OtpRequestPayload): Promise<OtpRequestResponse> {
  if (!hasApiBaseUrl) {
    await delay(400);
    return { ok: true };
  }
  return apiRequest<OtpRequestResponse>('/auth/otp/request', {
    method: 'POST',
    body: payload,
    auth: false,
  });
}

export async function verifyOtp(payload: OtpVerifyPayload): Promise<AuthSession> {
  if (!hasApiBaseUrl) {
    await delay(700);
    if (payload.code === '0000') {
      throw new ApiError("That code isn't right. Check the SMS and try again.", 400, 'invalid_code');
    }
    return {
      accessToken: 'mock-access-token',
      refreshToken: 'mock-refresh-token',
      user: { id: 'mock-user', name: 'Aisha', phone: payload.phone },
    };
  }
  return apiRequest<AuthSession>('/auth/otp/verify', {
    method: 'POST',
    body: payload,
    auth: false,
  });
}

export type MePhoneRequestPayload = { phone: string; proofToken?: string };
export type MePhoneRequestResponse = {
  ok: true;
  otpLength: number;
  resendAfterSeconds: number;
  debugCode?: string;
};
export type MePhoneVerifyPayload = { phone: string; code: string; proofToken?: string };
export type MePhoneVerifyResponse = { ok: true; phone: string; phoneVerified: true };
export type PhoneProofResponse = { proofToken: string; expiresInSeconds: number };

export async function requestMePhone(payload: MePhoneRequestPayload): Promise<MePhoneRequestResponse> {
  if (!hasMePhoneUrl) {
    await delay(400);
    return { ok: true, otpLength: 4, resendAfterSeconds: 60 };
  }
  return apiRequest<MePhoneRequestResponse>('/me/phone/request', {
    method: 'POST',
    body: payload,
    auth: true,
  });
}

export async function verifyMePhone(payload: MePhoneVerifyPayload): Promise<MePhoneVerifyResponse> {
  if (!hasMePhoneUrl) {
    await delay(700);
    if (payload.code === '0000') {
      throw new ApiError("That code isn't right. Check the SMS and try again.", 400, 'invalid_code');
    }
    return { ok: true, phone: payload.phone, phoneVerified: true };
  }
  return apiRequest<MePhoneVerifyResponse>('/me/phone/verify', {
    method: 'POST',
    body: payload,
    auth: true,
  });
}

/** Step 1 of changing a verified number: a code to the number on file. */
export async function requestPhoneProof(): Promise<{ ok: true; otpLength: number; debugCode?: string }> {
  if (!hasMePhoneUrl) return { ok: true, otpLength: 4 };
  return apiRequest<{ ok: true; otpLength: number; debugCode?: string }>('/me/phone/proof/request', {
    method: 'POST',
    body: {},
    auth: true,
  });
}

export async function verifyPhoneProof(code: string): Promise<PhoneProofResponse> {
  if (!hasMePhoneUrl) return { proofToken: 'mock-proof-token', expiresInSeconds: 600 };
  return apiRequest<PhoneProofResponse>('/me/phone/proof/verify', {
    method: 'POST',
    body: { code },
    auth: true,
  });
}

export type MeProfile = {
  id: string;
  full_name: string;
  phone: string | null;
  phone_verified_at?: string | null;
  role: string;
  status: string;
  phoneVerified?: boolean;
  phoneVerifyRequired?: boolean;
};

/** `GET /me` — used at app start so a number verified elsewhere shows up here. */
export async function fetchMe(): Promise<MeProfile> {
  const data = await apiRequest<{ profile: MeProfile }>('/me', { method: 'GET', auth: true });
  return data.profile;
}

// Password recovery ---------------------------------------------------------

export type RecoverRequestResponse = {
  ok: true;
  otpLength: number;
  resendAfterSeconds: number;
  debugCode?: string;
};

export async function recoverRequest(identifier: string): Promise<RecoverRequestResponse> {
  if (!hasApiBaseUrl) {
    await delay(400);
    return { ok: true, otpLength: 4, resendAfterSeconds: 60 };
  }
  return apiRequest<RecoverRequestResponse>('/auth/recover/request', {
    method: 'POST',
    body: { identifier },
    auth: false,
  });
}

export async function recoverVerify(identifier: string, code: string): Promise<{ resetToken: string }> {
  if (!hasApiBaseUrl) {
    if (code === '0000') {
      throw new ApiError("That code isn't right. Check the SMS and try again.", 400, 'invalid_code');
    }
    return { resetToken: 'mock-reset-token' };
  }
  return apiRequest<{ resetToken: string }>('/auth/recover/verify', {
    method: 'POST',
    body: { identifier, code },
    auth: false,
  });
}

export async function recoverReset(resetToken: string, newPassword: string): Promise<{ ok: true }> {
  if (!hasApiBaseUrl) {
    await delay(500);
    return { ok: true };
  }
  return apiRequest<{ ok: true }>('/auth/recover/reset', {
    method: 'POST',
    body: { resetToken, newPassword },
    auth: false,
  });
}

export async function refreshSession(refreshToken: string): Promise<RefreshResponse> {
  if (!hasApiBaseUrl) {
    await delay(200);
    return { accessToken: 'mock-access-token' };
  }
  return apiRequest<RefreshResponse>('/auth/refresh', {
    method: 'POST',
    body: { refreshToken },
    auth: false,
  });
}
