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

// ---------------------------------------------------------------------------
// Added cases: T-AUTO-1 … T-AUTO-19 and the runnable T-SEC cases
// ---------------------------------------------------------------------------

let phoneSeq = 0;
function freshPhone() {
  phoneSeq += 1;
  return '7' + String(Date.now() + phoneSeq * 7919).slice(-8);
}

let emailSeq = 0;
function freshEmail(prefix) {
  emailSeq += 1;
  return `${prefix}-${Date.now()}-${emailSeq}@gabfix.test`;
}

async function startSignup(body) {
  const response = await fetch(`${API_URL}/staff/signup/start`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: ANON_KEY,
      Authorization: `Bearer ${ANON_KEY}`,
    },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await json(response) };
}

async function startRecovery(body) {
  const response = await fetch(`${API_URL}/staff/recover/start`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: ANON_KEY,
      Authorization: `Bearer ${ANON_KEY}`,
    },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await json(response) };
}

async function passwordGrant(email, password) {
  const response = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: ANON_KEY,
      Authorization: `Bearer ${ANON_KEY}`,
    },
    body: JSON.stringify({ email, password }),
  });
  return { status: response.status, body: await json(response) };
}

async function apiWithToken(method, path, token, body) {
  const init = {
    method,
    headers: {
      'Content-Type': 'application/json',
      apikey: ANON_KEY,
      Authorization: `Bearer ${token}`,
    },
  };
  if (body !== undefined) init.body = JSON.stringify(body);
  const response = await fetch(`${API_URL}${path}`, init);
  return { status: response.status, body: await json(response) };
}

function errorCode(result) {
  return result.body && result.body.error ? result.body.error.code : undefined;
}

let inviteFixture = null;

test('T-AUTO-1 a guessed code cannot start a sign-up', async () => {
  const result = await startSignup({
    code: 'ZZZZ-ZZZZ-ZZZZ',
    fullName: 'Guessed Code Tester',
    email: freshEmail('guessed'),
    phone: freshPhone(),
    password: 'Password1',
    surface: 'erp',
  });
  if (result.status !== 400) {
    throw new Error(`expected 400, got ${result.status} ${JSON.stringify(result.body)}`);
  }
  if (errorCode(result) !== 'invalid_code') {
    throw new Error(`expected invalid_code, got ${JSON.stringify(result.body)}`);
  }
});

test('T-AUTO-3 / T-SEC-6 master code is refused on the staff app', async () => {
  if (MISSING_MASTER) {
    throw new Error('ADMIN_MASTER_CODE is required to test the wrong-surface master code');
  }
  const result = await startSignup({
    code: adminMasterCode,
    fullName: 'Master Surface Tester',
    email: freshEmail('master-erp'),
    phone: freshPhone(),
    password: 'Password1',
    surface: 'erp',
  });
  if (result.status !== 403) {
    throw new Error(`expected 403, got ${result.status} ${JSON.stringify(result.body)}`);
  }
  if (errorCode(result) !== 'wrong_surface') {
    throw new Error(`expected wrong_surface, got ${JSON.stringify(result.body)}`);
  }
});

test('T-SEC-12 an eight-character master code is not accepted', async () => {
  if (MISSING_MASTER) {
    throw new Error('ADMIN_MASTER_CODE is required to test a truncated master code');
  }
  const short = adminMasterCode.replace(/[^A-Za-z0-9]/g, '').slice(0, 8);
  const result = await startSignup({
    code: short,
    fullName: 'Short Master Tester',
    email: freshEmail('short-master'),
    phone: freshPhone(),
    password: 'Password1',
    surface: 'admin',
  });
  if (result.status !== 400 || errorCode(result) !== 'invalid_code') {
    throw new Error(`expected 400 invalid_code, got ${result.status} ${JSON.stringify(result.body)}`);
  }
});

test('T-AUTO-18 weak password is rejected at start for sign-up and recovery', async () => {
  const signup = await startSignup({
    code: 'ZZZZ-ZZZZ-ZZZZ',
    fullName: 'Weak Password Tester',
    email: freshEmail('weak'),
    phone: freshPhone(),
    password: 'short',
    surface: 'erp',
  });
  if (signup.status !== 400 || errorCode(signup) !== 'weak_password') {
    throw new Error(`sign-up: expected 400 weak_password, got ${signup.status} ${JSON.stringify(signup.body)}`);
  }

  const recovery = await startRecovery({
    code: 'ZZZZ-ZZZZ-ZZZZ',
    email: MANAGER_EMAIL,
    newPassword: 'short',
    surface: 'admin',
  });
  if (recovery.status !== 400 || errorCode(recovery) !== 'weak_password') {
    throw new Error(`recovery: expected 400 weak_password, got ${recovery.status} ${JSON.stringify(recovery.body)}`);
  }
});

test('T-AUTO-4 invite code is role- and phone-bound and single-use', async () => {
  if (MISSING_MASTER) {
    throw new Error('ADMIN_MASTER_CODE is required to issue invite codes');
  }
  if (!ownerToken) {
    throw new Error('no owner token');
  }
  const phone = freshPhone();
  const email = freshEmail('invite-bound');
  const issue = await issueInviteCode(
    { kind: 'invite', role: 'technician', inviteePhone: phone, masterCode: adminMasterCode },
    ownerToken,
  );
  if (issue.status !== 201 || !issue.body?.code) {
    throw new Error(`issue invite failed: ${issue.status} ${JSON.stringify(issue.body)}`);
  }
  const code = issue.body.code;

  // Wrong surface: a technician code is for the staff app, not the dashboard.
  const wrongSurface = await startSignup({
    code,
    fullName: 'Invite Surface Tester',
    email,
    phone,
    password: 'Password1',
    surface: 'admin',
  });
  if (wrongSurface.status !== 403 || errorCode(wrongSurface) !== 'wrong_surface') {
    throw new Error(`expected 403 wrong_surface, got ${wrongSurface.status} ${JSON.stringify(wrongSurface.body)}`);
  }

  // Wrong phone: the code is bound to the number it was issued for.
  const wrongPhone = await startSignup({
    code,
    fullName: 'Invite Surface Tester',
    email,
    phone: freshPhone(),
    password: 'Password1',
    surface: 'erp',
  });
  if (wrongPhone.status !== 400 || errorCode(wrongPhone) !== 'phone_mismatch') {
    throw new Error(`expected 400 phone_mismatch, got ${wrongPhone.status} ${JSON.stringify(wrongPhone.body)}`);
  }

  // Correct surface and phone: start and complete, consuming the code.
  const start = await startSignup({
    code,
    fullName: 'Invite Bound Tester',
    email,
    phone,
    password: 'Password1',
    surface: 'erp',
  });
  if (start.status !== 200 || !start.body?.challengeId || !start.body?.debugCode) {
    throw new Error(`signup start failed: ${start.status} ${JSON.stringify(start.body)}`);
  }
  const verify = await verifyOtp(start.body.challengeId, start.body.debugCode);
  if (verify.status !== 200 || verify.body?.user?.role !== 'technician') {
    throw new Error(`signup verify failed: ${verify.status} ${JSON.stringify(verify.body)}`);
  }
  createdEmails.push(email);
  createdPhones.push(phone);

  // Second use of the same code is refused.
  const reuse = await startSignup({
    code,
    fullName: 'Invite Reuse Tester',
    email: freshEmail('invite-reuse'),
    phone: freshPhone(),
    password: 'Password1',
    surface: 'erp',
  });
  if (reuse.status !== 400 || errorCode(reuse) !== 'invalid_code') {
    throw new Error(`expected 400 invalid_code for reuse, got ${reuse.status} ${JSON.stringify(reuse.body)}`);
  }

  // T-AUTO-13: revoking an already-used code is a 404.
  const codeRecord = await codeByCode(code);
  if (!codeRecord) throw new Error('consumed invite not found');
  const revoke = await revokeCode(codeRecord.id, ownerToken);
  if (revoke.status !== 404 || errorCode(revoke) !== 'code_not_found') {
    throw new Error(`expected 404 code_not_found, got ${revoke.status} ${JSON.stringify(revoke.body)}`);
  }

  const profile = await profileForEmail(email);
  inviteFixture = {
    code,
    codeId: codeRecord.id,
    profileId: profile ? profile.id : null,
    challengeId: start.body.challengeId,
    email,
    phone,
    password: 'Password1',
  };
});

test('T-AUTO-6 staff login returns no tokens and the Supabase grant does not work', async () => {
  if (!inviteFixture) {
    throw new Error('no sign-up fixture from T-AUTO-4');
  }
  const response = await fetch(`${API_URL}/staff/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: ANON_KEY,
      Authorization: `Bearer ${ANON_KEY}`,
    },
    body: JSON.stringify({ email: inviteFixture.email, password: inviteFixture.password, surface: 'erp' }),
  });
  const payload = await json(response);
  if (response.status !== 200) {
    throw new Error(`login failed: ${response.status} ${JSON.stringify(payload)}`);
  }
  for (const key of ['accessToken', 'refreshToken', 'access_token', 'refresh_token', 'session']) {
    if (payload && payload[key] !== undefined) {
      throw new Error(`staff login must not return ${key}: ${JSON.stringify(payload)}`);
    }
  }
  if (!payload.challengeId) throw new Error('login returned no challenge');

  // The account's Supabase password was randomised at creation, so the legacy grant fails.
  const grant = await passwordGrant(inviteFixture.email, inviteFixture.password);
  if (grant.status === 200) {
    throw new Error('Supabase password grant succeeded for a staff account');
  }
});

test('T-AUTO-14 an expired invite code cannot start a sign-up', async () => {
  if (MISSING_MASTER) {
    throw new Error('ADMIN_MASTER_CODE is required to issue invite codes');
  }
  if (!ownerToken) throw new Error('no owner token');
  const phone = freshPhone();
  const issue = await issueInviteCode(
    { kind: 'invite', role: 'technician', inviteePhone: phone, masterCode: adminMasterCode },
    ownerToken,
  );
  if (issue.status !== 201 || !issue.body?.code) {
    throw new Error(`issue invite failed: ${issue.status} ${JSON.stringify(issue.body)}`);
  }
  const record = await codeByCode(issue.body.code);
  if (!record) throw new Error('invite not persisted');
  const aged = await adminFetch(
    `/staff_access_codes?id=eq.${encodeURIComponent(record.id)}`,
    'PATCH',
    { expires_at: new Date(Date.now() - 60000).toISOString() },
  );
  if (aged.status !== 200 && aged.status !== 204) {
    throw new Error(`could not expire the code: ${aged.status} ${JSON.stringify(aged.body)}`);
  }
  const result = await startSignup({
    code: issue.body.code,
    fullName: 'Expired Code Tester',
    email: freshEmail('expired'),
    phone,
    password: 'Password1',
    surface: 'erp',
  });
  if (result.status !== 400 || errorCode(result) !== 'invalid_code') {
    throw new Error(`expected 400 invalid_code, got ${result.status} ${JSON.stringify(result.body)}`);
  }
});

test('T-AUTO-12 concurrent redemption of one code creates exactly one account', async () => {
  if (MISSING_MASTER) {
    throw new Error('ADMIN_MASTER_CODE is required to issue invite codes');
  }
  if (!ownerToken) throw new Error('no owner token');
  const issue = await issueInviteCode(
    { kind: 'invite', role: 'technician', masterCode: adminMasterCode },
    ownerToken,
  );
  if (issue.status !== 201 || !issue.body?.code) {
    throw new Error(`issue invite failed: ${issue.status} ${JSON.stringify(issue.body)}`);
  }
  const code = issue.body.code;
  const candidates = [
    { email: freshEmail('race-a'), phone: freshPhone() },
    { email: freshEmail('race-b'), phone: freshPhone() },
  ];
  for (const candidate of candidates) {
    createdEmails.push(candidate.email);
    createdPhones.push(candidate.phone);
  }

  const starts = await Promise.all(
    candidates.map((candidate) =>
      startSignup({
        code,
        fullName: 'Race Tester',
        email: candidate.email,
        phone: candidate.phone,
        password: 'Password1',
        surface: 'erp',
      }),
    ),
  );
  for (const start of starts) {
    if (start.status !== 200 || !start.body?.challengeId) {
      throw new Error(`parallel signup start failed: ${start.status} ${JSON.stringify(start.body)}`);
    }
  }

  const verifies = await Promise.all(
    starts.map((start) => verifyOtp(start.body.challengeId, start.body.debugCode)),
  );
  const statuses = verifies.map((v) => v.status).sort();
  if (statuses[0] !== 200 || statuses[1] !== 400) {
    throw new Error(`expected one 200 and one 400, got ${JSON.stringify(verifies.map((v) => [v.status, v.body]))}`);
  }

  let accounts = 0;
  for (const candidate of candidates) {
    const profile = await profileForEmail(candidate.email);
    if (profile) accounts += 1;
  }
  if (accounts !== 1) {
    throw new Error(`expected exactly one account, found ${accounts}`);
  }
});

test('T-AUTO-7 login on the wrong app is refused', async () => {
  const result = await login(TECHNICIAN_EMAIL, PASSWORD, 'admin');
  if (result.status === 429) {
    throw new Error('login-ip bucket too full; retry after the 15-minute window');
  }
  if (result.status !== 403 || errorCode(result) !== 'wrong_surface') {
    throw new Error(`expected 403 wrong_surface, got ${result.status} ${JSON.stringify(result.body)}`);
  }
});

test('T-SEC-5 stored code, OTP and password values are hashes', async () => {
  if (!inviteFixture) throw new Error('no sign-up fixture from T-AUTO-4');
  const codeRow = await codeByCode(inviteFixture.code);
  if (!codeRow) throw new Error('access code row not found');
  if (!/^[0-9a-f]{64}$/.test(String(codeRow.code_hash))) {
    throw new Error(`code_hash is not a sha256 hex digest: ${codeRow.code_hash}`);
  }
  if (String(codeRow.code_hint).length !== 4) {
    throw new Error(`code_hint should be the last four characters: ${codeRow.code_hint}`);
  }

  if (!inviteFixture.profileId) throw new Error('no profile id for the sign-up fixture');
  const creds = await credentialsForProfile(inviteFixture.profileId);
  if (!creds) throw new Error('credentials row not found');
  if (!/^pbkdf2\$\d+\$[0-9a-f]+\$[0-9a-f]+$/.test(String(creds.password_hash))) {
    throw new Error('password_hash is not a pbkdf2 digest');
  }

  const challenges = await adminFetch(
    `/staff_challenges?id=eq.${encodeURIComponent(inviteFixture.challengeId)}`,
  );
  const challenge = (challenges.body || [])[0];
  if (!challenge) throw new Error('signup challenge not found');
  if (!/^[0-9a-f]{64}$/.test(String(challenge.otp_hash))) {
    throw new Error(`otp_hash is not a sha256 hex digest: ${challenge.otp_hash}`);
  }
  const payloadText = JSON.stringify(challenge.payload || {});
  if (payloadText.includes(inviteFixture.password)) {
    throw new Error('challenge payload contains the plain password');
  }
});

test('T-AUTO-8 recovery code is bound to its email and replaces the old password', async () => {
  if (MISSING_MASTER) {
    throw new Error('ADMIN_MASTER_CODE is required to test recovery');
  }
  if (!ownerToken) throw new Error('no owner token');
  // This case signs the manager in twice and earlier cases already used her
  // per-email bucket (8 / 15 min), so start from a clean slate.
  await clearThrottleBuckets();
  const managerProfile = await profileForEmail(MANAGER_EMAIL);
  if (!managerProfile) throw new Error('manager profile not found');
  const issue = await issueRecoveryCode(managerProfile.id, ownerToken);
  if (issue.status !== 201 || !issue.body?.code) {
    throw new Error(`issue recovery failed: ${issue.status} ${JSON.stringify(issue.body)}`);
  }
  const code = issue.body.code;

  // A code issued for one person is useless with someone else's email.
  const wrongEmail = await startRecovery({
    code,
    email: SUPPORT_EMAIL,
    newPassword: 'BrandNew1',
    surface: 'admin',
  });
  if (wrongEmail.status !== 400 || errorCode(wrongEmail) !== 'invalid_code') {
    throw new Error(`expected 400 invalid_code for the wrong email, got ${wrongEmail.status} ${JSON.stringify(wrongEmail.body)}`);
  }

  try {
    const start = await startRecovery({
      code,
      email: MANAGER_EMAIL,
      newPassword: 'BrandNew1',
      surface: 'admin',
    });
    if (start.status !== 200 || !start.body?.challengeId) {
      throw new Error(`recovery start failed: ${start.status} ${JSON.stringify(start.body)}`);
    }
    const verify = await verifyOtp(start.body.challengeId, start.body.debugCode);
    if (verify.status !== 200) {
      throw new Error(`recovery verify failed: ${verify.status} ${JSON.stringify(verify.body)}`);
    }

    const oldPassword = await login(MANAGER_EMAIL, PASSWORD, 'admin');
    if (oldPassword.status !== 401) {
      throw new Error(`old password should stop working, got ${oldPassword.status}`);
    }
    const newPassword = await login(MANAGER_EMAIL, 'BrandNew1', 'admin');
    if (newPassword.status !== 200) {
      throw new Error(`new password should work, got ${newPassword.status} ${JSON.stringify(newPassword.body)}`);
    }
  } finally {
    await restoreSeededPassword(managerProfile.id);
  }
});

test('T-AUTO-17 login is throttled per email', async () => {
  const email = freshEmail('throttle');
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const result = await login(email, 'wrong-password', 'admin');
    if (result.status !== 401) {
      throw new Error(`attempt ${attempt + 1} should be 401, got ${result.status} ${JSON.stringify(result.body)}`);
    }
  }
  const ninth = await login(email, 'wrong-password', 'admin');
  if (ninth.status !== 429 || errorCode(ninth) !== 'too_many_attempts') {
    throw new Error(`ninth attempt should be 429 too_many_attempts, got ${ninth.status} ${JSON.stringify(ninth.body)}`);
  }
});

test('T-SEC-9 OTP verify with a random id leaks nothing', async () => {
  const result = await verifyOtp(crypto.randomUUID(), '000000');
  if (result.status !== 400 || errorCode(result) !== 'invalid_code') {
    throw new Error(`expected 400 invalid_code, got ${result.status} ${JSON.stringify(result.body)}`);
  }
});

test('T-SEC-10 unknown email and wrong password look the same', async () => {
  await clearThrottleBuckets();
  const unknown = await login(freshEmail('unknown'), 'wrong-password', 'admin');
  const known = await login(MANAGER_EMAIL, 'wrong-password', 'admin');
  if (unknown.status !== 401 || known.status !== 401) {
    throw new Error(`expected both 401, got ${unknown.status} and ${known.status}`);
  }
  const unknownError = unknown.body && unknown.body.error;
  const knownError = known.body && known.body.error;
  if (!unknownError || !knownError) {
    throw new Error('expected error payloads for both attempts');
  }
  if (unknownError.code !== knownError.code || unknownError.message !== knownError.message) {
    throw new Error(`responses differ: ${JSON.stringify([unknownError, knownError])}`);
  }
});

test('T-AUTO-11 staff cannot sign in through the customer routes', async () => {
  const loginResp = await fetch(`${API_URL}/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: ANON_KEY,
      Authorization: `Bearer ${ANON_KEY}`,
    },
    body: JSON.stringify({ identifier: SUPPORT_EMAIL, password: PASSWORD }),
  });
  const loginBody = await json(loginResp);
  if (loginResp.status !== 403 || (loginBody?.error?.code !== 'staff_sign_in')) {
    throw new Error(`expected 403 staff_sign_in, got ${loginResp.status} ${JSON.stringify(loginBody)}`);
  }

  const requestResp = await fetch(`${API_URL}/auth/otp/request`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: ANON_KEY,
      Authorization: `Bearer ${ANON_KEY}`,
    },
    body: JSON.stringify({ phone: '0700000003' }),
  });
  const requestBody = await json(requestResp);
  // The customer route answers the same way for every number and only issues a
  // code to a customer profile, so a staff number gets no code at all.
  if (requestResp.status !== 200 || requestBody?.debugCode) {
    throw new Error(`otp request failed: ${requestResp.status} ${JSON.stringify(requestBody)}`);
  }
  const verifyResp = await fetch(`${API_URL}/auth/otp/verify`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: ANON_KEY,
      Authorization: `Bearer ${ANON_KEY}`,
    },
    body: JSON.stringify({ phone: '0700000003', code: '000000' }),
  });
  const verifyBody = await json(verifyResp);
  if (verifyResp.status !== 400 || verifyBody?.error?.code !== 'invalid_code') {
    throw new Error(`expected 400 invalid_code, got ${verifyResp.status} ${JSON.stringify(verifyBody)}`);
  }
});

test('T-AUTO-16 / T-SEC-2 five wrong OTPs lock the challenge and resend is rate-limited', async () => {
  await clearThrottleBuckets();
  const loginResult = await login(MANAGER_EMAIL, PASSWORD, 'admin', true);
  if (loginResult.status !== 200) {
    throw new Error(`login failed: ${loginResult.status} ${JSON.stringify(loginResult.body)}`);
  }
  const { challengeId, debugCode } = loginResult;

  // A resend within 60 s of the send is refused.
  const early = await resendOtp(challengeId);
  if (early.status !== 429 || errorCode(early) !== 'otp_throttled') {
    throw new Error(`expected 429 otp_throttled, got ${early.status} ${JSON.stringify(early.body)}`);
  }

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const wrong = await verifyOtp(challengeId, attempt % 2 === 0 ? '000000' : '111111');
    if (wrong.status !== 400 || errorCode(wrong) !== 'invalid_code') {
      throw new Error(`wrong try ${attempt + 1} should be 400 invalid_code, got ${wrong.status} ${JSON.stringify(wrong.body)}`);
    }
  }

  // The sixth try is refused even with the right code: the challenge is locked.
  const locked = await verifyOtp(challengeId, debugCode);
  if (locked.status !== 429 || errorCode(locked) !== 'too_many_attempts') {
    throw new Error(`expected 429 too_many_attempts, got ${locked.status} ${JSON.stringify(locked.body)}`);
  }

  // A different challenge is unaffected.
  const fresh = await login(MANAGER_EMAIL, PASSWORD, 'admin', true);
  if (fresh.status !== 200) {
    throw new Error(`second login failed: ${fresh.status} ${JSON.stringify(fresh.body)}`);
  }
  const verified = await verifyOtp(fresh.challengeId, fresh.debugCode);
  if (verified.status !== 200) {
    throw new Error(`fresh challenge should still verify, got ${verified.status} ${JSON.stringify(verified.body)}`);
  }
});

test('T-SEC-7 an invite cannot be issued for admin', async () => {
  if (!ownerToken) throw new Error('no owner token');
  const result = await issueInviteCode(
    { kind: 'invite', role: 'admin', masterCode: adminMasterCode },
    ownerToken,
  );
  if (result.status !== 400 || errorCode(result) !== 'invalid_role') {
    throw new Error(`expected 400 invalid_role, got ${result.status} ${JSON.stringify(result.body)}`);
  }
});

test('T-AUTO-10 / T-SEC-8 a manager token cannot use the owner routes', async () => {
  await clearThrottleBuckets();
  const managerProfile = await profileForEmail(MANAGER_EMAIL);
  if (!managerProfile) throw new Error('manager profile not found');
  await restoreSeededPassword(managerProfile.id);
  const manager = await loginWithToken(MANAGER_EMAIL, PASSWORD, 'admin');
  if (manager.status !== 200 || !manager.token) {
    throw new Error(`manager login failed: ${manager.status} ${JSON.stringify(manager.body)}`);
  }
  const members = await apiWithToken('GET', '/staff/members', manager.token);
  if (members.status !== 403 || errorCode(members) !== 'forbidden') {
    throw new Error(`expected 403 forbidden on members, got ${members.status} ${JSON.stringify(members.body)}`);
  }
  const codes = await apiWithToken('POST', '/staff/codes', manager.token, { kind: 'invite', role: 'technician' });
  if (codes.status !== 403 || errorCode(codes) !== 'forbidden') {
    throw new Error(`expected 403 forbidden on codes, got ${codes.status} ${JSON.stringify(codes.body)}`);
  }
});

test('T-AUTO-19 a legacy account migrates on first staff sign-in', async () => {
  const email = freshEmail('legacy');
  // The profile trigger copies user_metadata.phone straight in, so pass the
  // same 10-digit form the app stores (freshPhone returns the 9-digit input).
  const phone = '0' + freshPhone();
  createdEmails.push(email);
  createdPhones.push(phone);

  const createResp = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
    },
    body: JSON.stringify({
      email,
      password: PASSWORD,
      email_confirm: true,
      user_metadata: { full_name: 'Legacy Tester', phone },
    }),
  });
  const created = await json(createResp);
  if (!createResp.ok) {
    throw new Error(`could not create the legacy user: ${createResp.status} ${JSON.stringify(created)}`);
  }

  const profile = await profileForEmail(email);
  if (!profile) throw new Error('legacy profile was not created by the trigger');
  const patched = await adminFetch(
    `/profiles?id=eq.${encodeURIComponent(profile.id)}`,
    'PATCH',
    { role: 'technician', phone, status: 'active' },
  );
  if (patched.status !== 200 && patched.status !== 204) {
    throw new Error(`could not prepare the legacy profile: ${patched.status} ${JSON.stringify(patched.body)}`);
  }
  const credentialsBefore = await credentialsForProfile(profile.id);
  if (credentialsBefore) throw new Error('legacy fixture should start without a credentials row');

  const first = await loginWithToken(email, PASSWORD, 'erp');
  if (first.status !== 200 || !first.token) {
    throw new Error(`legacy sign-in failed: ${first.status} ${JSON.stringify(first.body)}`);
  }
  if (first.user?.role !== 'technician') {
    throw new Error(`expected the technician role, got ${JSON.stringify(first.user)}`);
  }

  const migrated = await credentialsForProfile(profile.id);
  if (!migrated) throw new Error('legacy sign-in did not save a credentials row');
  const lockedGrant = await passwordGrant(email, PASSWORD);
  if (lockedGrant.status === 200) {
    throw new Error('the Supabase password grant still works after migration');
  }
  const second = await loginWithToken(email, PASSWORD, 'erp');
  if (second.status !== 200 || !second.token) {
    throw new Error(`migrated sign-in failed: ${second.status} ${JSON.stringify(second.body)}`);
  }
});

test('T-AUTO-2 / T-AUTO-9 / T-AUTO-15 master code signs up and reinstates an owner', async () => {
  if (MISSING_MASTER) {
    throw new Error('ADMIN_MASTER_CODE is required to test master sign-up and recovery');
  }
  const email = freshEmail('master-owner');
  const phone = freshPhone();
  createdEmails.push(email);
  createdPhones.push(phone);

  const start = await startSignup({
    code: adminMasterCode,
    fullName: 'Master Owner Tester',
    email,
    phone,
    password: 'Password1',
    surface: 'admin',
  });
  if (start.status !== 200 || !start.body?.challengeId || !start.body?.debugCode) {
    throw new Error(`master signup start failed: ${start.status} ${JSON.stringify(start.body)}`);
  }

  // The OTP is required: a wrong code is rejected.
  const wrongOtp = await verifyOtp(start.body.challengeId, '000000');
  if (wrongOtp.status !== 400 || errorCode(wrongOtp) !== 'invalid_code') {
    throw new Error(`expected 400 invalid_code for a wrong OTP, got ${wrongOtp.status} ${JSON.stringify(wrongOtp.body)}`);
  }
  const verify = await verifyOtp(start.body.challengeId, start.body.debugCode);
  if (verify.status !== 200 || !verify.body?.accessToken) {
    throw new Error(`master signup verify failed: ${verify.status} ${JSON.stringify(verify.body)}`);
  }
  if (verify.body.user?.role !== 'admin') {
    throw new Error(`master sign-up should create an admin, got ${JSON.stringify(verify.body.user)}`);
  }

  const ownerProfile = await profileForEmail(email);
  if (!ownerProfile) throw new Error('master sign-up created no profile');

  // Deactivate, then reinstate through master recovery.
  const deactivated = await adminFetch(
    `/profiles?id=eq.${encodeURIComponent(ownerProfile.id)}`,
    'PATCH',
    { status: 'deactivated', deactivated_at: new Date().toISOString() },
  );
  if (deactivated.status !== 200 && deactivated.status !== 204) {
    throw new Error(`could not deactivate the owner: ${deactivated.status} ${JSON.stringify(deactivated.body)}`);
  }

  try {
    // The master code is dashboard-only.
    const wrongSurface = await startRecovery({
      code: adminMasterCode,
      email,
      newPassword: 'Recovered1',
      surface: 'erp',
    });
    if (wrongSurface.status !== 403 || errorCode(wrongSurface) !== 'wrong_surface') {
      throw new Error(`expected 403 wrong_surface, got ${wrongSurface.status} ${JSON.stringify(wrongSurface.body)}`);
    }

    const recover = await startRecovery({
      code: adminMasterCode,
      email,
      newPassword: 'Recovered1',
      surface: 'admin',
    });
    if (recover.status !== 200 || !recover.body?.challengeId) {
      throw new Error(`master recovery start failed: ${recover.status} ${JSON.stringify(recover.body)}`);
    }
    const recovered = await verifyOtp(recover.body.challengeId, recover.body.debugCode);
    if (recovered.status !== 200 || !recovered.body?.accessToken) {
      throw new Error(`master recovery verify failed: ${recovered.status} ${JSON.stringify(recovered.body)}`);
    }

    const reinstated = await profileForEmail(email);
    if (!reinstated || reinstated.status !== 'active' || reinstated.role !== 'admin') {
      throw new Error(`owner was not reinstated: ${JSON.stringify(reinstated)}`);
    }
    const login = await loginWithToken(email, 'Recovered1', 'admin');
    if (login.status !== 200 || !login.token) {
      throw new Error(`recovered owner cannot sign in: ${login.status} ${JSON.stringify(login.body)}`);
    }
  } finally {
    await adminFetch(
      `/profiles?id=eq.${encodeURIComponent(ownerProfile.id)}`,
      'PATCH',
      { status: 'active', deactivated_at: null },
    );
  }
});

test('T-AUTO-15 a recovery code is refused for a deactivated account', async () => {
  if (MISSING_MASTER) {
    throw new Error('ADMIN_MASTER_CODE is required to issue recovery codes');
  }
  if (!ownerToken) throw new Error('no owner token');
  if (!inviteFixture?.profileId) throw new Error('no technician profile from T-AUTO-4');

  const issue = await issueRecoveryCode(inviteFixture.profileId, ownerToken);
  if (issue.status !== 201 || !issue.body?.code) {
    throw new Error(`issue recovery failed: ${issue.status} ${JSON.stringify(issue.body)}`);
  }
  const deactivated = await adminFetch(
    `/profiles?id=eq.${encodeURIComponent(inviteFixture.profileId)}`,
    'PATCH',
    { status: 'deactivated', deactivated_at: new Date().toISOString() },
  );
  if (deactivated.status !== 200 && deactivated.status !== 204) {
    throw new Error(`could not deactivate the technician: ${deactivated.status} ${JSON.stringify(deactivated.body)}`);
  }

  const result = await startRecovery({
    code: issue.body.code,
    email: inviteFixture.email,
    newPassword: 'Recovered1',
    surface: 'erp',
  });
  if (result.status !== 403 || errorCode(result) !== 'deactivated') {
    throw new Error(`expected 403 deactivated, got ${result.status} ${JSON.stringify(result.body)}`);
  }
});

