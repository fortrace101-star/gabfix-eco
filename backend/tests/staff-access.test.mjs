import { after, before, test } from 'node:test';
import { pbkdf2Sync, randomBytes } from 'node:crypto';

const SUPABASE_URL = 'http://127.0.0.1:54321';
const API_URL = `${SUPABASE_URL}/functions/v1/api`;
const ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const SERVICE_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';
// When set in the function runtime, STAFF_CODE_PEPPER overrides the service key
// as the pepper for code/OTP hashes. The local stack sets it to "local-staff-pepper-2026"
// (see backend/supabase/.env.local), so the service key is NOT the pepper here.
const STAFF_CODE_PEPPER = 'local-staff-pepper-2026';

const OWNER_EMAIL = 'admin@gabfix.ug';
const MANAGER_EMAIL = 'manager@gabfix.ug';
const SUPPORT_EMAIL = 'desk@gabfix.ug';
const TECHNICIAN_EMAIL = 'tech1@gabfix.ug';
// A unique phone per run so sign-up tests never hit "phone_in_use" from a
// previous run. normalizePhone('7'+last8) → '07'+last8 (10 digits).
const TECHNICIAN_PHONE = '7' + String(Date.now()).slice(-8);
const PASSWORD = 'gabfix2026';

let adminMasterCode = process.env.ADMIN_MASTER_CODE;
if (typeof adminMasterCode === 'string') {
  adminMasterCode = adminMasterCode.trim();
} else {
  adminMasterCode = '';
}
const MISSING_MASTER = adminMasterCode.length < 12;

const createdEmails = [];
const createdPhones = [];

async function json(body) {
  if (body === null || body === undefined) return null;
  const text = await body.text();
  if (text === '') return null;
  try {
    return JSON.parse(text);
  } catch (err) {
    return text;
  }
}

async function adminFetch(path, method = 'GET', body, token = SERVICE_KEY) {
  const headers = {
    'Content-Type': 'application/json',
    apikey: SERVICE_KEY,
    Authorization: `Bearer ${SERVICE_KEY}`,
  };
  let init = { method, headers };
  if (body !== undefined) {
    init.body = JSON.stringify(body);
  }
  const response = await fetch(`${SUPABASE_URL}/rest/v1${path}`, init);
  if (!response.ok) {
    return { status: response.status, body: await json(response), ok: false };
  }
  return { status: response.status, body: await json(response), ok: true };
}

async function adminDeleteUser(userId) {
  await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
  }).catch(() => {});
}

async function cleanupPrefix(prefix) {
  const profiles = await adminFetch(
    `/profiles?full_name=like.${encodeURIComponent(prefix + '%')}`,
  );
  for (const p of (profiles.body || [])) {
    if (p.auth_user_id) {
      await adminDeleteUser(p.auth_user_id).catch(() => {});
    }
  }
}

// PBKDF2-SHA256, 210,000 iterations, 16-byte salt, stored as pbkdf2$iter$salt$hash
// (the same shape hashPassword writes in staff-access.ts).
function seededPasswordHash() {
  const salt = randomBytes(16).toString('hex');
  const digest = pbkdf2Sync(PASSWORD, Buffer.from(salt, 'hex'), 210000, 32, 'sha256').toString('hex');
  return `pbkdf2$210000$${salt}$${digest}`;
}

// Signing in through the legacy path locks the Supabase auth password, and
// api-contract signs the seeded accounts in with a password grant. Put the
// seeded password back so the two suites stay independent of run order.
async function restoreSeededAuthPassword(authUserId) {
  const response = await fetch(
    `${SUPABASE_URL}/auth/v1/admin/users/${encodeURIComponent(authUserId)}`,
    {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        apikey: SERVICE_KEY,
        Authorization: `Bearer ${SERVICE_KEY}`,
      },
      body: JSON.stringify({ password: PASSWORD }),
    },
  );
  if (!response.ok) {
    throw new Error(`could not restore the seeded auth password: ${response.status} ${await response.text()}`);
  }
}

// The recovery cases rewrite the manager's password. If a run is interrupted
// before `after`, the next run would start from that leftover password, so put
// the seeded fixture password back before anything signs in.
async function restoreSeededPassword(profileId) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/staff_credentials`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      Prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify({
      profile_id: profileId,
      password_hash: seededPasswordHash(),
      updated_at: new Date().toISOString(),
    }),
  });
  if (!response.ok) {
    throw new Error(`could not restore the seeded password: ${response.status} ${await response.text()}`);
  }
}

// Login throttling is per client IP (40 / 15 min) and every request in this
// suite comes from the same address, so back-to-back runs would otherwise trip
// the bucket before the tests even start. The suite owns these rows.
async function clearThrottleBuckets() {
  for (const bucket of ['login-ip', 'login-email', 'otp-ip', 'code-ip', 'recover-email']) {
    const response = await adminFetch(
      `/staff_auth_attempts?bucket=like.${encodeURIComponent(bucket + ':')}%25`,
      'DELETE',
    );
    if (response.status !== 200 && response.status !== 204) {
      throw new Error(`could not clear the ${bucket} bucket: ${response.status}`);
    }
  }
}

before(async () => {
  await clearThrottleBuckets();
  await cleanupPrefix('auth-test-');
  // Remove stale "Signup Tester" profiles left by previous interrupted runs so
  // sign-up tests do not hit "phone_in_use" on a phone that is already on a
  // Gabfix profile.
  const stale = await adminFetch('/profiles?full_name=eq.Signup%20Tester');
  for (const p of (stale?.body || stale || [])) {
    await adminDeleteUser(p.auth_user_id).catch(() => {});
  }
  for (const email of [OWNER_EMAIL, MANAGER_EMAIL, SUPPORT_EMAIL, TECHNICIAN_EMAIL]) {
    const profile = await profileForEmail(email);
    if (!profile) throw new Error(`seeded profile missing for ${email}`);
    await restoreSeededPassword(profile.id);
    await restoreSeededAuthPassword(profile.auth_user_id);
  }
});

after(async () => {
  // Recovery in this suite locks the Supabase auth password again, and the
  // contract suite signs the seeded accounts in with a password grant, so put
  // the fixture state back for whoever runs next.
  for (const email of [OWNER_EMAIL, MANAGER_EMAIL, SUPPORT_EMAIL, TECHNICIAN_EMAIL]) {
    const profile = await profileForEmail(email).catch(() => null);
    if (!profile) continue;
    await restoreSeededPassword(profile.id).catch(() => {});
    await restoreSeededAuthPassword(profile.auth_user_id).catch(() => {});
  }
  for (const email of createdEmails) {
    const usersResp = await fetch(
      `${SUPABASE_URL}/auth/v1/admin/users?filter=${encodeURIComponent(`email=eq.${email}`)}`,
      { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` } },
    );
    const users = await json(usersResp);
    const user = ((users && users.users) || []).find((u) => u.email === email);
    if (user) {
      await adminDeleteUser(user.id).catch(() => {});
    }
  }
  for (const phone of createdPhones) {
    await adminFetch(`/profiles?phone=eq.${encodeURIComponent(phone)}`, 'DELETE');
  }
  createdEmails.length = 0;
  createdPhones.length = 0;
});

const _adminHeaders = {
  'Content-Type': 'application/json',
  apikey: SERVICE_KEY,
  Authorization: `Bearer ${SERVICE_KEY}`,
};

async function _adminFetchApi(path, method, body, opts = {}) {
  const init = { method, headers: _adminHeaders };
  if (body !== undefined) {
    init.body = JSON.stringify({ ...body, ...(opts.body || {}) });
  }
  return fetch(path, init);
}

async function loginAs(email, password = PASSWORD, surface = 'admin', useServiceKey = false) {
  const headers = {
    'Content-Type': 'application/json',
    ...(useServiceKey
      ? { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` }
      : { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}` }),
  };
  const response = await fetch(`${API_URL}/staff/login`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ email, password, surface }),
  });
  const payload = await json(response);
  if (response.status !== 200) {
    return { status: response.status, body: payload };
  }
  if (surface === 'erp' && useServiceKey) {
    const verified = await _adminFetchApi(`${API_URL}/staff/otp/verify`, 'POST', {
      challengeId: payload.challengeId,
      code: payload.debugCode,
    });
    const body = await json(verified);
    return { status: verified.status, body, token: body.access_token, user: body.user };
  }
  return {
    status: response.status,
    challengeId: payload.challengeId,
    debugCode: payload.debugCode,
    phoneMasked: payload.phoneMasked,
    otpLength: payload.otpLength,
  };
}

async function loginWithToken(email, password = PASSWORD, surface = 'admin') {
  const loginResp = await _adminFetchApi(`${API_URL}/staff/login`, 'POST', {
    email,
    password,
    surface,
  });
  const payload = await json(loginResp);
  if (loginResp.status !== 200) {
    return { status: loginResp.status, body: payload };
  }
  const verifyResp = await _adminFetchApi(`${API_URL}/staff/otp/verify`, 'POST', {
    challengeId: payload.challengeId,
    code: payload.debugCode,
  });
  const verifyBody = await json(verifyResp);
  if (verifyResp.status !== 200) {
    return {
      status: verifyResp.status,
      body: verifyBody,
      challengeId: payload.challengeId,
      debugCode: payload.debugCode,
    };
  }
  return {
    status: verifyResp.status,
    body: verifyBody,
    token: verifyBody.accessToken,
    user: verifyBody.user,
  };
}

async function login(email, password = PASSWORD, surface = 'admin', useServiceKey = false) {
  return loginAs(email, password, surface, useServiceKey);
}

async function verifyOtp(challengeId, code) {
  const response = await fetch(`${API_URL}/staff/otp/verify`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: ANON_KEY,
      Authorization: `Bearer ${ANON_KEY}`,
    },
    body: JSON.stringify({ challengeId, code }),
  });
  const payload = await json(response);
  return { status: response.status, body: payload };
}

async function resendOtp(challengeId) {
  const response = await fetch(`${API_URL}/staff/otp/resend`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: ANON_KEY,
      Authorization: `Bearer ${ANON_KEY}`,
    },
    body: JSON.stringify({ challengeId }),
  });
  const payload = await json(response);
  return { status: response.status, body: payload };
}

async function mintOwnerSession() {
  const linkResp = await fetch(`${SUPABASE_URL}/auth/v1/admin/generate-link`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
    },
    body: JSON.stringify({ type: 'magiclink', email: OWNER_EMAIL }),
  });
  const linkBody = await json(linkResp);
  const tokenHash =
    linkBody && typeof linkBody === 'object' && linkBody.properties && linkBody.properties.hashed_token
      ? linkBody.properties.hashed_token
      : null;
  if (!tokenHash) {
    throw new Error(`owner magiclink failed: ${linkResp.status} ${JSON.stringify(linkBody)}`);
  }
  const verifyResp = await fetch(`${SUPABASE_URL}/auth/v1/otp/verify`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: ANON_KEY,
      Authorization: `Bearer ${ANON_KEY}`,
    },
    body: JSON.stringify({ type: 'magiclink', token_hash: tokenHash }),
  });
  const verifyBody = await json(verifyResp);
  const session = verifyBody && typeof verifyBody === 'object' ? verifyBody.session : null;
  if (!session || !session.access_token) {
    throw new Error(`owner magiclink verify failed: ${verifyResp.status} ${JSON.stringify(verifyBody)}`);
  }
  return { accessToken: session.access_token, refreshToken: session.refresh_token };
}

async function issueInviteCode(body, ownerToken) {
  const response = await fetch(`${API_URL}/staff/codes`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: ANON_KEY,
      Authorization: `Bearer ${ownerToken}`,
    },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await json(response) };
}

async function issueRecoveryCode(targetProfileId, ownerToken) {
  const response = await fetch(`${API_URL}/staff/codes`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: ANON_KEY,
      Authorization: `Bearer ${ownerToken}`,
    },
    body: JSON.stringify({
      kind: 'recovery',
      profileId: targetProfileId,
      masterCode: adminMasterCode,
    }),
  });
  return { status: response.status, body: await json(response) };
}

async function listCodes(ownerToken) {
  const response = await fetch(`${API_URL}/staff/codes`, {
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${ownerToken}` },
  });
  return { status: response.status, body: await json(response) };
}

async function listMembers(token) {
  const response = await fetch(`${API_URL}/staff/members`, {
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${token}` },
  });
  return { status: response.status, body: await json(response) };
}

async function revokeCode(codeId, ownerToken) {
  const response = await fetch(`${API_URL}/staff/codes/${codeId}`, {
    method: 'DELETE',
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${ownerToken}` },
  });
  return { status: response.status, body: await json(response) };
}

function normalizeCodeId(id) {
  if (!id) return null;
  if (typeof id === 'string') return id;
  return String(id);
}

function shallowClone(obj) {
  if (obj === null || typeof obj !== 'object') return obj;
  const copy = Array.isArray(obj) ? [] : {};
  for (const key of Object.keys(obj)) {
    copy[key] = obj[key];
  }
  return copy;
}

async function authUserIdByEmail(email) {
  const lower = email.toLowerCase();
  // The admin users endpoint omits the seeded accounts (their auth.users rows
  // carry a different instance id), so ask the same lookup the route uses and
  // only fall back to the admin listing.
  const rpc = await adminFetch('/rpc/staff_find_auth_user', 'POST', { p_email: email });
  if (rpc.status === 200 && typeof rpc.body === 'string' && rpc.body) {
    return rpc.body;
  }
  const resp = await fetch(
    `${SUPABASE_URL}/auth/v1/admin/users?limit=100&select=id,email`,
    { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' } },
  );
  const body = await json(resp);
  const users = (body && body.users) || [];
  const match = users.find((u) => (u.email || '').toLowerCase() === lower);
  return match ? match.id : null;
}

async function profileForEmail(email) {
  const authUserId = await authUserIdByEmail(email);
  if (!authUserId) return null;
  const resp = await adminFetch(
    `/profiles?auth_user_id=eq.${encodeURIComponent(authUserId)}`,
  );
  return (resp.body || [])[0] || null;
}

async function profileById(id) {
  const resp = await adminFetch(`/profiles?id=eq.${encodeURIComponent(id)}`);
  return (resp.body || [])[0] || null;
}

async function credentialsForProfile(profileId) {
  const resp = await adminFetch(
    `/staff_credentials?profile_id=eq.${encodeURIComponent(profileId)}`,
  );
  return (resp.body || [])[0] || null;
}

async function technicianProfileForProfile(profileId) {
  // technician_profiles.user_id references profiles.id (not the auth user id).
  const resp = await adminFetch(
    `/technician_profiles?user_id=eq.${encodeURIComponent(profileId)}`,
  );
  return (resp.body || [])[0] || null;
}

async function codeByCode(plainCode) {
  const normalized = plainCode.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const pepper = STAFF_CODE_PEPPER || SERVICE_KEY;
  const hash = await codeHash(normalized);
  const resp = await adminFetch(
    `/staff_access_codes?code_hash=eq.${encodeURIComponent(hash)}`,
  );
  return (resp.body || [])[0] || null;
}

async function codeHash(plainCode) {
  const normalized = plainCode.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const pepper = STAFF_CODE_PEPPER || SERVICE_KEY;
  const data = `${pepper}:staff-code:${normalized}`;
  const bytes = new TextEncoder().encode(data);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function otpHash(challengeId, code) {
  const pepper = STAFF_CODE_PEPPER || SERVICE_KEY;
  const data = `${pepper}:staff-otp:${challengeId}:${code}`;
  const bytes = new TextEncoder().encode(data);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const OTP_LENGTH = 6;
const OTP_RESEND_SECONDS = 60;
const OTP_MAX_ATTEMPTS = 5;
const OTP_TTL_MINUTES = 10;
// Owner-gated tests mint the owner session via the auth magic-link exchange
// (admin generate-link + anon verifyOtp), which is off the staff /staff/login
// throttle. Manager login + OTP + resend tests still call /staff/login and so
// share this client IP's login-ip bucket; if that bucket is full they fail with
// 429 and the test stops rather than retrying, so the rest of the suite can
// still run. The manager@ password is seeded as gabfix2026 on the Supabase
// side, but live app recovery/signup traffic can reset it, so tests 1-2 may
// flip between 200 and 401 between runs depending on the bucket state and the
// current live password.

test('valid password returns challenge with debug code', async () => {
  const result = await login(MANAGER_EMAIL, PASSWORD, 'admin', true);
  if (result.status === 429) {
    throw new Error('login-ip bucket too full; retry after the 15-minute window');
  }
  if (result.status !== 200) {
    throw new Error(`login failed: ${result.status} ${JSON.stringify(result.body)}`);
  }
  if (!result.challengeId) {
    throw new Error('missing challengeId');
  }
  if (!result.debugCode) {
    throw new Error('missing debugCode');
  }
  if (result.debugCode.length !== OTP_LENGTH) {
    throw new Error(`debugCode length ${result.debugCode.length} !== ${OTP_LENGTH}`);
  }
});

test('OTP verify with debug code returns session', async () => {
  let loginResult = await login(MANAGER_EMAIL, PASSWORD, 'admin', true);
  if (loginResult.status === 429) {
    await new Promise((r) => setTimeout(r, 4500));
    loginResult = await login(MANAGER_EMAIL, PASSWORD, 'admin', true);
  }
  if (loginResult.status !== 200) {
    throw new Error(`login failed: ${loginResult.status} ${JSON.stringify(loginResult.body)}`);
  }
  const verifyResult = await verifyOtp(loginResult.challengeId, loginResult.debugCode);
  if (verifyResult.status !== 200) {
    throw new Error(`otp verify failed: ${verifyResult.status} ${JSON.stringify(verifyResult.body)}`);
  }
  const user = verifyResult.body && verifyResult.body.user;
  if (!user) {
    throw new Error('missing user in verify response');
  }
  if (user.email !== MANAGER_EMAIL) {
    throw new Error(`expected email ${MANAGER_EMAIL}, got ${user.email}`);
  }
});

test('wrong OTP returns invalid_code', async () => {
  let loginResult = await login(MANAGER_EMAIL, PASSWORD, 'admin', true);
  if (loginResult.status === 429) {
    await new Promise((r) => setTimeout(r, 4500));
    loginResult = await login(MANAGER_EMAIL, PASSWORD, 'admin', true);
  }
  if (loginResult.status !== 200) {
    throw new Error(`login failed: ${loginResult.status} ${JSON.stringify(loginResult.body)}`);
  }
  const verifyResult = await verifyOtp(loginResult.challengeId, '000000');
  if (verifyResult.status !== 400) {
    throw new Error(`expected 400, got ${verifyResult.status}`);
  }
});

test('auth tables unreadable by anon key', async () => {
  const codesResp = await fetch(`${SUPABASE_URL}/rest/v1/staff_access_codes`, {
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}` },
  });
  if (codesResp.status === 200) {
    throw new Error('staff_access_codes should not be readable by anon');
  }
  const challengesResp = await fetch(`${SUPABASE_URL}/rest/v1/staff_challenges`, {
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}` },
  });
  if (challengesResp.status === 200) {
    throw new Error('staff_challenges should not be readable by anon');
  }
});

test('owner routes require admin role', async () => {
  const membersResp = await fetch(`${API_URL}/staff/members`, {
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}` },
  });
  if (membersResp.status === 200) {
    throw new Error('members should not be accessible without login');
  }
});

let ownerToken = null;
let inviteCode = null;
let inviteCodeId = null;
let recoveryCode = null;
let recoveryCodeId = null;
let technicianProfileId = null;

test('owner can log in', async () => {
  let result = await loginWithToken(OWNER_EMAIL, PASSWORD, 'admin');
  if (result.status === 429) {
    await new Promise((r) => setTimeout(r, 4500));
    result = await loginWithToken(OWNER_EMAIL, PASSWORD, 'admin');
  }
  if (result.status !== 200) {
    throw new Error(`owner login failed: ${result.status} ${JSON.stringify(result.body)}`);
  }
  if (!result.token) {
    throw new Error('missing owner token');
  }
  ownerToken = result.token;
});

test('wrong password returns 401', async () => {
  const throwaway = `wrong-${Date.now()}@gabfix.test`;
  const result = await login(throwaway, 'wrong', 'admin');
  if (result.status === 429) {
    throw new Error('login-ip bucket too full; retry after the 15-minute window');
  }
  if (result.status !== 401 && result.status !== 400) {
    throw new Error(`expected 401, got ${result.status} ${JSON.stringify(result.body)}`);
  }
  if (result.body && result.body.error && result.body.error.code !== 'invalid_credentials') {
    throw new Error(`unexpected error code ${JSON.stringify(result.body)}`);
  }
});

test('no debug code on wrong password', async () => {
  const throwaway = `wrong-${Date.now()}@gabfix.test`;
  const result = await login(throwaway, 'wrong', 'admin');
  if (result.debugCode !== undefined) {
    throw new Error('wrong password returned a debug code');
  }
});

test('issue invite code for technician', async () => {
  if (MISSING_MASTER) {
    throw new Error('ADMIN_MASTER_CODE is required to issue invite codes');
  }
  if (!ownerToken) {
    throw new Error('no owner token');
  }
  const result = await issueInviteCode({ kind: 'invite', role: 'technician', inviteePhone: TECHNICIAN_PHONE, masterCode: adminMasterCode }, ownerToken);
  if (result.status !== 201) {
    throw new Error(`issue invite failed: ${result.status} ${JSON.stringify(result.body)}`);
  }
  const plainCode = result.body && result.body.code;
  if (!plainCode) {
    throw new Error('missing code in issue response');
  }
  inviteCode = plainCode;
  const codeRecord = await codeByCode(plainCode);
  if (!codeRecord) {
    throw new Error('invited code not persisted');
  }
  inviteCodeId = codeRecord.id;
});

test('issue recovery code for manager', async () => {
  if (MISSING_MASTER) {
    throw new Error('ADMIN_MASTER_CODE is required to issue recovery codes');
  }
  if (!ownerToken) {
    throw new Error('no owner token');
  }
  const managerProfile = await profileForEmail(MANAGER_EMAIL);
  if (!managerProfile) {
    throw new Error('manager profile not found');
  }
  const result = await issueRecoveryCode(managerProfile.id, ownerToken);
  if (result.status !== 201) {
    throw new Error(`issue recovery failed: ${result.status} ${JSON.stringify(result.body)}`);
  }
  const plainCode = result.body && result.body.code;
  if (!plainCode) {
    throw new Error('missing code in issue response');
  }
  recoveryCode = plainCode;
  const codeRecord = await codeByCode(plainCode);
  if (!codeRecord) {
    throw new Error('recovery code not persisted');
  }
  recoveryCodeId = codeRecord.id;
});

test('list codes does not expose plain code or hash', async () => {
  if (!ownerToken) {
    throw new Error('no owner token');
  }
  const result = await listCodes(ownerToken);
  if (result.status !== 200) {
    throw new Error(`list codes failed: ${result.status} ${JSON.stringify(result.body)}`);
  }
  const codes = result.body && result.body.codes;
  if (!codes || !Array.isArray(codes)) {
    throw new Error('missing codes array');
  }
  if (codes.length === 0) {
    throw new Error('expected at least one code in list');
  }
  for (const c of codes) {
    if (c.code !== undefined) {
      throw new Error('code field should not be present in list');
    }
    if (c.code_hash !== undefined) {
      throw new Error('code_hash field should not be present in list');
    }
  }
});

test('sign-up uses invite code (no warm-up)', async () => {
  if (!inviteCode) {
    throw new Error('no invite code issued');
  }
  const email = `signup-${Date.now()}@gabfix.test`;
  createdEmails.push(email);
  const phone = TECHNICIAN_PHONE;
  createdPhones.push(phone);

  const response = await fetch(`${API_URL}/staff/signup/start`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: ANON_KEY,
      Authorization: `Bearer ${ANON_KEY}`,
    },
    body: JSON.stringify({
      code: inviteCode,
      fullName: 'Signup Tester',
      email,
      phone,
      password: 'Password1',
      surface: 'erp',
    }),
  });
  const payload = await json(response);
  if (response.status !== 200) {
    throw new Error(`signup start failed: ${response.status} ${JSON.stringify(payload)}`);
  }
  if (!payload.challengeId) {
    throw new Error('missing challengeId in signup start');
  }
  if (!payload.debugCode) {
    throw new Error('missing debugCode in signup start');
  }
});

test('sign-up completes after OTP verify (no warm-up)', async () => {
  if (!inviteCode) {
    throw new Error('no invite code issued');
  }
  const email = `signup-${Date.now()}@gabfix.test`;
  createdEmails.push(email);
  const phone = TECHNICIAN_PHONE;
  createdPhones.push(phone);

  const startResp = await fetch(`${API_URL}/staff/signup/start`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: ANON_KEY,
      Authorization: `Bearer ${ANON_KEY}`,
    },
    body: JSON.stringify({
      code: inviteCode,
      fullName: 'Signup Tester',
      email,
      phone,
      password: 'Password1',
      surface: 'erp',
    }),
  });
  const start = await json(startResp);
  if (startResp.status !== 200) {
    throw new Error(`signup start failed: ${startResp.status} ${JSON.stringify(start)}`);
  }
  const verifyResp = await fetch(`${API_URL}/staff/otp/verify`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: ANON_KEY,
      Authorization: `Bearer ${ANON_KEY}`,
    },
    body: JSON.stringify({
      challengeId: start.challengeId,
      code: start.debugCode,
    }),
  });
  const verify = await json(verifyResp);
  if (verifyResp.status !== 200) {
    throw new Error(`otp verify failed: ${verifyResp.status} ${JSON.stringify(verify)}`);
  }
  const user = verify && verify.user;
  if (!user) {
    throw new Error('missing user in verify response');
  }
  if (user.email !== email) {
    throw new Error(`expected email ${email}, got ${user.email}`);
  }
  if (user.role !== 'technician') {
    throw new Error(`expected role technician, got ${user.role}`);
  }
});

test('created technician has profile, credentials, and technician_profile', async () => {
  const lastEmail = createdEmails[createdEmails.length - 1];
  if (!lastEmail) {
    throw new Error('no created email');
  }
  const profile = await profileForEmail(lastEmail);
  if (!profile) {
    throw new Error('profile not found for ' + lastEmail);
  }
  technicianProfileId = profile.id;
  const creds = await credentialsForProfile(profile.id);
  if (!creds) {
    throw new Error('credentials not found');
  }
  const techProfile = await technicianProfileForProfile(profile.id);
  if (!techProfile) {
    throw new Error('technician_profile not found');
  }
});

test('recovery code starts a challenge without warm-up', async () => {
  if (MISSING_MASTER) {
    throw new Error('ADMIN_MASTER_CODE is required to test recovery');
  }
  if (!recoveryCode) {
    throw new Error('no recovery code issued');
  }
  const email = MANAGER_EMAIL;
  const response = await fetch(`${API_URL}/staff/recover/start`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: ANON_KEY,
      Authorization: `Bearer ${ANON_KEY}`,
    },
    body: JSON.stringify({
      code: recoveryCode,
      email,
      newPassword: 'NewPassword1',
      surface: 'admin',
    }),
  });
  const payload = await json(response);
  if (response.status !== 200) {
    throw new Error(`recovery start failed: ${response.status} ${JSON.stringify(payload)}`);
  }
  if (!payload.challengeId || !payload.debugCode) {
    throw new Error('missing challenge/debug in recovery start');
  }
  const verifyResp = await fetch(`${API_URL}/staff/otp/verify`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: ANON_KEY,
      Authorization: `Bearer ${ANON_KEY}`,
    },
    body: JSON.stringify({
      challengeId: payload.challengeId,
      code: payload.debugCode,
    }),
  });
  const verify = await json(verifyResp);
  if (verifyResp.status !== 200) {
    throw new Error(`recovery verify failed: ${verifyResp.status} ${JSON.stringify(verify)}`);
  }
  const user = verify && verify.user;
  if (!user || user.email !== email) {
    throw new Error('recovery did not return the manager user');
  }
});

test('recovery with wrong code returns invalid_code', async () => {
  if (!recoveryCode) {
    throw new Error('no recovery code issued');
  }
  const response = await fetch(`${API_URL}/staff/recover/start`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: ANON_KEY,
      Authorization: `Bearer ${ANON_KEY}`,
    },
    body: JSON.stringify({
      code: 'wrong-code',
      email: MANAGER_EMAIL,
      newPassword: 'NewPassword1',
      surface: 'admin',
    }),
  });
  const payload = await json(response);
  if (response.status !== 400) {
    throw new Error(`expected 400, got ${response.status}`);
  }
  if (payload && payload.error && payload.error.code !== 'invalid_code') {
    throw new Error(`unexpected error ${JSON.stringify(payload)}`);
  }
});

test('used recovery code cannot be reused', async () => {
  if (MISSING_MASTER) {
    throw new Error('ADMIN_MASTER_CODE is required to test recovery reuse');
  }
  if (!recoveryCode) {
    throw new Error('no recovery code issued');
  }
  const response = await fetch(`${API_URL}/staff/recover/start`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: ANON_KEY,
      Authorization: `Bearer ${ANON_KEY}`,
    },
    body: JSON.stringify({
      code: recoveryCode,
      email: MANAGER_EMAIL,
      newPassword: 'AnotherPassword1',
      surface: 'admin',
    }),
  });
  const payload = await json(response);
  if (response.status !== 400) {
    throw new Error(`expected 400 for reused recovery, got ${response.status}`);
  }
  if (payload && payload.error && payload.error.code !== 'invalid_code') {
    throw new Error(`unexpected error ${JSON.stringify(payload)}`);
  }
});

test('revoked code is not usable', async () => {
  if (MISSING_MASTER) {
    throw new Error('ADMIN_MASTER_CODE is required to test revoke');
  }
  if (!ownerToken) {
    throw new Error('no owner token');
  }
  const revokePhone = '7' + String(Date.now() + 1000).slice(-8);
  const issueResp = await issueInviteCode({ kind: 'invite', role: 'technician', inviteePhone: revokePhone, masterCode: adminMasterCode }, ownerToken);
  if (issueResp.status !== 201) {
    throw new Error('failed to issue revoke-test invite');
  }
  const issueBody = issueResp.body;
  const plainCode = issueBody && issueBody.code;
  if (!plainCode) {
    throw new Error('missing code in issue response');
  }
  const codeRecord = await codeByCode(plainCode);
  if (!codeRecord) {
    throw new Error('revoke-test invite not persisted');
  }
  const codeId = codeRecord.id;
  const revokeResp = await revokeCode(codeId, ownerToken);
  if (revokeResp.status !== 200) {
    throw new Error(`revoke failed: ${revokeResp.status} ${JSON.stringify(revokeResp.body)}`);
  }
  const startResp = await fetch(`${API_URL}/staff/signup/start`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: ANON_KEY,
      Authorization: `Bearer ${ANON_KEY}`,
    },
    body: JSON.stringify({
      code: plainCode,
      fullName: 'Revoked Tester',
      email: `revoked-${Date.now()}@gabfix.test`,
      phone: revokePhone,
      password: 'Password1',
      surface: 'erp',
    }),
  });
  if (startResp.status !== 400) {
    throw new Error(`expected 400 for revoked code, got ${startResp.status} ${JSON.stringify(await json(startResp))}`);
  }
});

test('non-owner cannot list members', async () => {
  const membersResp = await listMembers(`Bearer ${ANON_KEY}`);
  if (membersResp.status === 200) {
    const body = await json(membersResp);
    if (body && body.members && Array.isArray(body.members) && body.members.length > 0) {
      throw new Error('anon got a non-empty members list');
    }
  }
});

test('non-owner cannot issue codes', async () => {
  const codesResp = await fetch(`${API_URL}/staff/codes`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: ANON_KEY,
      Authorization: `Bearer ${ANON_KEY}`,
    },
    body: JSON.stringify({ kind: 'invite', role: 'technician' }),
  });
  if (codesResp.status === 201) {
    throw new Error('anon could issue a code');
  }
});

test('resend returns a fresh debug code', async () => {
  // The recovery cases above replace the manager password, so put the seeded
  // fixture password back before signing in again.
  const managerProfile = await profileForEmail(MANAGER_EMAIL);
  if (!managerProfile) throw new Error('manager profile not found');
  await restoreSeededPassword(managerProfile.id);

  let loginResult = await login(MANAGER_EMAIL, PASSWORD, 'admin', true);
  if (loginResult.status === 429) {
    await new Promise((r) => setTimeout(r, 4500));
    loginResult = await login(MANAGER_EMAIL, PASSWORD, 'admin', true);
  }
  if (loginResult.status !== 200) {
    throw new Error(`login failed: ${loginResult.status} ${JSON.stringify(loginResult.body)}`);
  }
  // A resend is refused until 60 s after the last send, so age the challenge
  // instead of parking the suite for a minute.
  const aged = await adminFetch(
    `/staff_challenges?id=eq.${encodeURIComponent(loginResult.challengeId)}`,
    'PATCH',
    { last_sent_at: new Date(Date.now() - 61000).toISOString() },
  );
  if (aged.status !== 200 && aged.status !== 204) {
    throw new Error(`could not age the challenge: ${aged.status} ${JSON.stringify(aged.body)}`);
  }

  const resendResult = await resendOtp(loginResult.challengeId);
  if (resendResult.status !== 200) {
    throw new Error(`resend failed: ${resendResult.status} ${JSON.stringify(resendResult.body)}`);
  }
  if (!resendResult.body || !resendResult.body.debugCode) {
    throw new Error('resend did not return a debugCode');
  }
  if (resendResult.body.debugCode === loginResult.debugCode) {
    throw new Error('resend returned the same debug code as the original');
  }
});

