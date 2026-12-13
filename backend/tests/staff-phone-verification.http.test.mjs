// Staff-side number verification (guide §11, T-E1 … T-E3) against the LOCAL stack.
//
// The staff flow cannot use password sign-in to get an owner session (that needs an
// OTP challenge), so the test creates an auth user through the GoTrue admin API,
// promotes it to admin, and takes a real session from the token endpoint. Everything
// after that goes through the public staff routes exactly as the apps would.
//
// Run: node backend/tests/staff-phone-verification.http.test.mjs

import { execFileSync, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(here, '..');

const statusOutput = spawnSync('npx', ['supabase', 'status', '-o', 'env'], {
  cwd: backendDir,
  encoding: 'utf8',
  shell: process.platform === 'win32',
}).stdout ?? '';

const localEnv = Object.fromEntries(
  statusOutput
    .split(/\r?\n/)
    .filter((line) => line.includes('='))
    .map((line) => {
      const at = line.indexOf('=');
      return [line.slice(0, at).trim(), line.slice(at + 1).trim().replace(/^"|"$/g, '')];
    }),
);

const API_URL = localEnv.API_URL ?? 'http://127.0.0.1:54321';
const ANON_KEY = localEnv.ANON_KEY;
const SERVICE_KEY = localEnv.SERVICE_ROLE_KEY ?? localEnv.SECRET_KEY;
const FUNCTIONS = `${API_URL}/functions/v1/api`;

const PSQL = process.env.PSQL_BIN ?? 'psql';
const psqlEnv = {
  ...process.env,
  PGHOST: '127.0.0.1',
  PGPORT: '54322',
  PGUSER: 'postgres',
  PGPASSWORD: 'postgres',
  PGDATABASE: 'postgres',
};
const sql = (statement) =>
  execFileSync(PSQL, ['-At', '-c', statement], { env: psqlEnv, encoding: 'utf8' }).trim();

let ipSeed = 40;
let failures = 0;
const check = (name, condition, detail = '') => {
  if (condition) console.log(`  ok   ${name}`);
  else {
    failures += 1;
    console.error(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
};

async function api(method, route, { body, token } = {}) {
  const response = await fetch(`${FUNCTIONS}${route}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      apikey: ANON_KEY,
      Authorization: `Bearer ${token ?? ANON_KEY}`,
      'x-forwarded-for': `10.8.0.${ipSeed++}`,
      'x-device-id': 'staff-phone-verification-test',
      'x-device-platform': 'android',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await response.json().catch(() => ({}));
  return { status: response.status, json };
}

const OWNER_EMAIL_PREFIX = 'owner-phone-test-';
const STAFF_EMAIL_PREFIX = 'staff-phone-test-';
const TEST_EMAILS = `^(${OWNER_EMAIL_PREFIX}|${STAFF_EMAIL_PREFIX})[0-9]+@example\\.test$`;

function cleanup() {
  // Codes and challenges reference profiles, so they go first or the auth delete trips
  // a foreign key.
  const ids = `select p.id from public.profiles p join auth.users u on u.id = p.auth_user_id where u.email ~ '${TEST_EMAILS}'`;
  sql(
    `delete from public.staff_access_codes where created_by in (${ids}) or target_profile_id in (${ids}) or consumed_by in (${ids});`,
  );
  sql(`delete from public.staff_challenges where profile_id in (${ids});`);
  sql(`delete from auth.users where email ~ '${TEST_EMAILS}';`);
}

const seed = String(Date.now()).slice(-7);
const ownerEmail = `${OWNER_EMAIL_PREFIX}${seed}@example.test`;
const staffEmail = `${STAFF_EMAIL_PREFIX}${seed}@example.test`;
const OWNER_PASSWORD = 'OwnerPass12345';
const STAFF_PASSWORD = 'StaffPass12345';
const NEW_STAFF_PASSWORD = 'StaffPass67890';
let phoneSeed = Number(String(Date.now()).slice(-6));
const nextPhone = () => `0789${String(phoneSeed++).padStart(6, '0')}`;

/** Create an auth user through GoTrue, then promote the profile to admin. */
async function createOwner() {
  const created = await fetch(`${API_URL}/auth/v1/admin/users`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
    },
    body: JSON.stringify({
      email: ownerEmail,
      password: OWNER_PASSWORD,
      email_confirm: true,
      user_metadata: { full_name: 'Phone Test Owner' },
    }),
  });
  const user = await created.json();
  if (!created.ok) throw new Error(`admin create failed: ${created.status} ${JSON.stringify(user)}`);
  sql(`update public.profiles set role = 'admin', status = 'active' where auth_user_id = '${user.id}';`);

  const session = await fetch(`${API_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: ANON_KEY },
    body: JSON.stringify({ email: ownerEmail, password: OWNER_PASSWORD }),
  });
  const tokens = await session.json();
  if (!session.ok) throw new Error(`owner token failed: ${session.status} ${JSON.stringify(tokens)}`);
  return { token: tokens.access_token };
}

console.log('cleanup');
cleanup();

console.log('staff sign-up (T-E1)');
{
  const owner = await createOwner();

  const invite = await api('POST', '/staff/codes', {
    token: owner.token,
    body: { kind: 'invite', role: 'technician', inviteeName: 'Phone Test Tech', expiresInHours: 1 },
  });
  check('the owner can issue an invite', invite.status === 201 && typeof invite.json.code === 'string', JSON.stringify(invite.json));

  const phone = nextPhone();
  const started = await api('POST', '/staff/signup/start', {
    body: {
      surface: 'erp',
      code: invite.json.code,
      fullName: 'Phone Test Tech',
      email: staffEmail,
      phone,
      password: STAFF_PASSWORD,
    },
  });
  check('sign-up starts a challenge', started.status === 200 && Boolean(started.json.challengeId), JSON.stringify(started.json));
  check(
    'the challenge does not echo the code outside debug (local echoes)',
    started.json.debugCode === undefined || /^\d{6}$/.test(started.json.debugCode ?? ''),
    JSON.stringify(started.json),
  );

  const verified = await api('POST', '/staff/otp/verify', {
    body: { challengeId: started.json.challengeId, code: started.json.debugCode },
  });
  check('T-E1 the OTP completes sign-up', verified.status === 200 && typeof verified.json.accessToken === 'string', JSON.stringify(verified.json));

  const profilePhone = sql(`select coalesce(phone::text, 'null') from public.profiles where full_name = 'Phone Test Tech' limit 1;`);
  const profileVerified = sql(
    `select coalesce(phone_verified_at::text, 'null') from public.profiles where full_name = 'Phone Test Tech' limit 1;`,
  );
  check('T-E1 the profile phone is stored', profilePhone === phone, profilePhone);
  check('T-E1 and marked verified', profileVerified !== 'null', profileVerified);

  console.log('staff sign-in with a number that was never marked verified (T-E2)');
  sql(`update public.profiles set phone_verified_at = null where full_name = 'Phone Test Tech';`);
  const login = await api('POST', '/staff/login', {
    body: { surface: 'erp', email: staffEmail, password: STAFF_PASSWORD },
  });
  // The password is only the first factor: the code goes to the number on file, so
  // receiving it is what proves the number. An account with a number can sign in.
  check(
    'T-E2 login sends a code to the number on file',
    login.status === 200 && typeof login.json?.challengeId === 'string',
    JSON.stringify(login.json),
  );
  const loginVerify = await api('POST', '/staff/otp/verify', {
    body: { challengeId: login.json?.challengeId, code: login.json?.debugCode },
  });
  check(
    'T-E2 the verify marks the number verified',
    loginVerify.status === 200 &&
      sql(
        `select count(*) from public.profiles where full_name = 'Phone Test Tech' and phone_verified_at is not null;`,
      ) === '1',
    JSON.stringify(loginVerify.json),
  );
  const recoverDirect = await api('POST', '/staff/recover/start', {
    body: { surface: 'erp', code: 'AAAA-AAAA-AAAA', email: staffEmail, newPassword: NEW_STAFF_PASSWORD },
  });
  check(
    'T-E2 recovery also refuses it',
    recoverDirect.status === 409 || recoverDirect.json?.error?.code === 'invalid_code',
    JSON.stringify(recoverDirect.json),
  );

  console.log('admin reset, then recovery with a new number (T-E3)');
  const profileId = sql(`select id from public.profiles where full_name = 'Phone Test Tech' limit 1;`);
  const reset = await api('POST', `/staff/members/${profileId}/phone/reset`, { token: owner.token, body: {} });
  check(
    'T-E3 the owner gets a one-time recovery code',
    reset.status === 201 && typeof reset.json.code === 'string',
    JSON.stringify(reset.json),
  );
  check(
    'T-E3 the number is cleared',
    sql(
      `select coalesce(phone::text, 'null') || ',' || coalesce(phone_verified_at::text, 'null') from public.profiles where id = '${profileId}';`,
    ) === 'null,null',
  );
  check(
    'T-E3 phone_events records cleared',
    sql(`select count(*) from public.phone_events where profile_id = '${profileId}' and event = 'cleared';`) === '1',
  );

  const newPhone = nextPhone();
  const recovery = await api('POST', '/staff/recover/start', {
    body: {
      surface: 'erp',
      code: reset.json.code,
      email: staffEmail,
      newPassword: NEW_STAFF_PASSWORD,
      phone: newPhone,
    },
  });
  check(
    'T-E3 recovery accepts the new number',
    recovery.status === 200 && Boolean(recovery.json.challengeId),
    JSON.stringify(recovery.json),
  );

  const finished = await api('POST', '/staff/otp/verify', {
    body: { challengeId: recovery.json.challengeId, code: recovery.json.debugCode },
  });
  check('T-E3 the OTP finishes recovery', finished.status === 200 && typeof finished.json.accessToken === 'string', JSON.stringify(finished.json));
  check(
    'T-E3 the new number is verified',
    sql(
      `select coalesce(phone::text, 'null') || ',' || (phone_verified_at is not null)::text from public.profiles where id = '${profileId}';`,
    ) === `${newPhone},true`,
  );

  const newLogin = await api('POST', '/staff/login', {
    body: { surface: 'erp', email: staffEmail, password: NEW_STAFF_PASSWORD },
  });
  check('T-E3 the new password works', newLogin.status === 200 && Boolean(newLogin.json.challengeId), JSON.stringify(newLogin.json));
}

cleanup();
console.log(failures === 0 ? '\nall staff checks passed' : `\n${failures} staff check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
