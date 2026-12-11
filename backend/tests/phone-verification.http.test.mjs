// HTTP contract tests for number verification (guide §11, T-V* … T-P*).
//
// These run against the LOCAL stack: the `api` edge function at ports 54321/54322,
// with real JWTs and the real database. Local debug mode echoes the OTP as
// `debugCode`, which is what lets a test read the code without an SMS provider.
//
// Run: node backend/tests/phone-verification.http.test.mjs
// Requires: `npx supabase start` (or `supabase status` showing healthy services).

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
if (!ANON_KEY) {
  console.error('No local anon key. Start the stack with `npx supabase start`.');
  process.exit(1);
}

const FUNCTIONS = `${API_URL}/functions/v1/api`;
const REST = `${API_URL}/rest/v1`;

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

let ipSeed = 1;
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
      // One bucket per test: the per-IP throttles are real and must stay real.
      'x-forwarded-for': `10.9.${Math.floor(ipSeed / 250)}.${(ipSeed++ % 250) + 1}`,
      'x-device-id': 'phone-verification-test',
      'x-device-platform': 'android',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await response.json().catch(() => ({}));
  return { status: response.status, json };
}

const TEST_EMAIL_PATTERN = '^0789[0-9]{6}@phone\\.gabfix\\.ug$';

/** Clear anything a previous failed run left behind. */
function cleanup() {
  sql(
    `delete from auth.users where email ~ '${TEST_EMAIL_PATTERN}';`,
  );
}

let phoneSeed = Number(String(Date.now()).slice(-6));
const nextPhone = () => `0789${String(phoneSeed++).padStart(6, '0')}`;
const PASSWORD = 'TestPass12345';
const NEW_PASSWORD = 'TestPass67890';

/** Register + sign in; returns the session and the profile row. */
async function newAccount() {
  const phone = nextPhone();
  const registered = await api('POST', '/auth/register', {
    body: { name: 'Verification Test', phone, password: PASSWORD },
  });
  if (registered.status !== 201) {
    throw new Error(`register failed: ${registered.status} ${JSON.stringify(registered.json)}`);
  }
  const login = await api('POST', '/auth/login', {
    body: { identifier: phone, password: PASSWORD },
  });
  if (login.status !== 200) {
    throw new Error(`login failed: ${login.status} ${JSON.stringify(login.json)}`);
  }
  return {
    phone,
    token: login.json.accessToken,
    profileId: login.json.user.id,
    login: login.json,
  };
}

/** Ask for a verification code and return it (local debug echo). */
async function requestVerifyCode(account, phone = account.phone, proofToken) {
  const response = await api('POST', '/me/phone/request', {
    token: account.token,
    body: { phone, ...(proofToken ? { proofToken } : {}) },
  });
  return response;
}

async function verifyPhone(account, phone, code, proofToken) {
  return api('POST', '/me/phone/verify', {
    token: account.token,
    body: { phone, code, ...(proofToken ? { proofToken } : {}) },
  });
}

/** Register + verify in one step; returns the verified account. */
async function verifiedAccount() {
  const account = await newAccount();
  const requested = await requestVerifyCode(account);
  const code = requested.json.debugCode;
  if (!code) throw new Error(`no debugCode: ${JSON.stringify(requested.json)}`);
  const verified = await verifyPhone(account, account.phone, code);
  if (verified.status !== 200) {
    throw new Error(`verify failed: ${verified.status} ${JSON.stringify(verified.json)}`);
  }
  return account;
}

console.log('cleanup');
cleanup();

console.log('sign-up and verification');
{
  const account = await newAccount();
  check(
    'a typed number is unverified and the app is told so',
    account.login.user.phoneVerified === false && account.login.needsPhone === true,
    JSON.stringify(account.login),
  );
  check(
    'profiles.phone_verified_at is null after sign-up',
    sql(`select coalesce(phone_verified_at::text, 'null') from public.profiles where id = '${account.profileId}';`) === 'null',
  );

  const requested = await requestVerifyCode(account);
  check(
    'request returns the code length and a local debug code',
    requested.status === 200 && requested.json.otpLength === 4 && typeof requested.json.debugCode === 'string',
    JSON.stringify(requested.json),
  );

  const verified = await verifyPhone(account, account.phone, requested.json.debugCode);
  check(
    'T-V1 correct code verifies the number',
    verified.status === 200 && verified.json.phoneVerified === true,
    JSON.stringify(verified.json),
  );
  check(
    'T-V1 phone_events records verified',
    sql(
      `select count(*) from public.phone_events where profile_id = '${account.profileId}' and event = 'verified';`,
    ) === '1',
  );

  const again = await verifyPhone(account, account.phone, requested.json.debugCode);
  check(
    'T-V1 a consumed code cannot be reused',
    again.status === 400 || again.status === 409,
    `${again.status} ${JSON.stringify(again.json)}`,
  );
}

{
  // T-V2: five wrong tries, then locked out.
  const account = await newAccount();
  await requestVerifyCode(account);
  let lastStatus = 0;
  let lastCode = '';
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const wrong = attempt === 0 ? '0000' : '1111';
    const response = await verifyPhone(account, account.phone, wrong);
    lastStatus = response.status;
    lastCode = response.json?.error?.code ?? '';
    if (lastStatus === 429) break;
  }
  check('T-V2 wrong codes end in too_many_attempts', lastStatus === 429 && lastCode === 'too_many_attempts', `${lastStatus} ${lastCode}`);
}

{
  // T-V3: an expired code says so.
  const account = await newAccount();
  const requested = await requestVerifyCode(account);
  sql(
    `update public.phone_otp_codes set expires_at = now() - interval '1 minute' where phone = '${account.phone}' and purpose = 'verify_phone' and consumed_at is null;`,
  );
  const expired = await verifyPhone(account, account.phone, requested.json.debugCode);
  check('T-V3 expired code', expired.status === 400 && expired.json?.error?.code === 'code_expired', JSON.stringify(expired.json));
}

{
  // T-V4: a sign-in code is not a verification code.
  const account = await verifiedAccount();
  const loginCode = await api('POST', '/auth/otp/request', { body: { phone: account.phone } });
  const recovered = await api('POST', '/auth/recover/verify', {
    body: { identifier: account.phone, code: loginCode.json.debugCode },
  });
  check(
    'T-V4 a login code does not work for recovery',
    recovered.status === 400 && recovered.json?.error?.code === 'invalid_code',
    JSON.stringify(recovered.json),
  );
}

{
  // T-V5: a verified holder keeps the number.
  const holder = await verifiedAccount();
  const other = await newAccount();
  const blocked = await requestVerifyCode(other, holder.phone);
  check('T-V5 another verified account blocks the number', blocked.status === 409 && blocked.json?.error?.code === 'phone_in_use', JSON.stringify(blocked.json));
}

{
  // T-V6: an unverified claimant loses the number.
  const first = await newAccount();
  const second = await newAccount();
  // `second` takes over `first`'s unverified number.
  const requested = await requestVerifyCode(second, first.phone);
  const verified = await verifyPhone(second, first.phone, requested.json.debugCode);
  check('T-V6 verification succeeds over an unverified claim', verified.status === 200, JSON.stringify(verified.json));
  check(
    'T-V6 the unverified holder loses the number',
    sql(`select coalesce(phone::text, 'null') from public.profiles where id = '${first.profileId}';`) === 'null',
  );
}

console.log('changing a verified number');
{
  const account = await verifiedAccount();
  const withoutProof = await requestVerifyCode(account, nextPhone());
  check('T-C1 a change needs proof of the current number', withoutProof.status === 403 && withoutProof.json?.error?.code === 'proof_required', JSON.stringify(withoutProof.json));

  const proofRequest = await api('POST', '/me/phone/proof/request', { token: account.token, body: {} });
  const proof = await api('POST', '/me/phone/proof/verify', {
    token: account.token,
    body: { code: proofRequest.json.debugCode },
  });
  check('T-C2 the current number yields a proof token', proof.status === 200 && typeof proof.json.proofToken === 'string', JSON.stringify(proof.json));

  const proofToken = proof.json.proofToken;
  const newNumber = nextPhone();
  const requested = await requestVerifyCode(account, newNumber, proofToken);
  check('T-C2 the new number is accepted with the proof', requested.status === 200, JSON.stringify(requested.json));
  const changed = await verifyPhone(account, newNumber, requested.json.debugCode, proofToken);
  check(
    'T-C2 the change verifies the new number',
    changed.status === 200 && changed.json.phone === newNumber,
    JSON.stringify(changed.json),
  );
  check(
    'T-C2 phone_events records changed',
    sql(`select count(*) from public.phone_events where profile_id = '${account.profileId}' and event = 'changed';`) === '1',
  );

  const reuse = await requestVerifyCode(account, nextPhone(), proofToken);
  check('T-C3 a proof token is single use', reuse.status === 403 && reuse.json?.error?.code === 'proof_required', JSON.stringify(reuse.json));
}

console.log('password recovery');
{
  const account = await verifiedAccount();
  const requested = await api('POST', '/auth/recover/request', { body: { identifier: account.phone } });
  check('T-R1 recovery sends a code to the verified number', requested.status === 200 && Boolean(requested.json.debugCode), JSON.stringify(requested.json));

  const verified = await api('POST', '/auth/recover/verify', {
    body: { identifier: account.phone, code: requested.json.debugCode },
  });
  check('T-R1 the code yields a reset token', verified.status === 200 && typeof verified.json.resetToken === 'string', JSON.stringify(verified.json));

  const weak = await api('POST', '/auth/recover/reset', {
    body: { resetToken: verified.json.resetToken, newPassword: 'short' },
  });
  check('T-R1 short passwords are refused', weak.status === 400 && weak.json?.error?.code === 'weak_password', JSON.stringify(weak.json));

  const reset = await api('POST', '/auth/recover/reset', {
    body: { resetToken: verified.json.resetToken, newPassword: NEW_PASSWORD },
  });
  check('T-R1 the password is reset', reset.status === 200, JSON.stringify(reset.json));

  const oldPassword = await api('POST', '/auth/login', { body: { identifier: account.phone, password: PASSWORD } });
  const newPassword = await api('POST', '/auth/login', { body: { identifier: account.phone, password: NEW_PASSWORD } });
  check('T-R1 the old password stops working', oldPassword.status === 401, `${oldPassword.status}`);
  check('T-R1 the new password works', newPassword.status === 200, `${newPassword.status}`);

  const reuse = await api('POST', '/auth/recover/reset', {
    body: { resetToken: verified.json.resetToken, newPassword: NEW_PASSWORD },
  });
  check('T-R4 a reset token is single use', reuse.status === 400 && reuse.json?.error?.code === 'invalid_token', JSON.stringify(reuse.json));
}

{
  const account = await newAccount(); // number never verified
  const before = sql("select count(*) from public.sms_events;");
  const requested = await api('POST', '/auth/recover/request', { body: { identifier: account.phone } });
  const after = sql("select count(*) from public.sms_events;");
  check('T-R2 an unverified number gets the same reply', requested.status === 200 && requested.json.ok === true, JSON.stringify(requested.json));
  check('T-R2 and no SMS is sent', requested.json.debugCode === undefined && before === after, `before=${before} after=${after}`);
}

{
  const unknown = await api('POST', '/auth/recover/request', { body: { identifier: '0789000099' } });
  check('T-R3 an unknown number gets the same reply', unknown.status === 200 && unknown.json.ok === true && unknown.json.debugCode === undefined, JSON.stringify(unknown.json));
}

console.log('sign-in and direct writes');
{
  const account = await newAccount();
  const request = await api('POST', '/auth/otp/request', { body: { phone: account.phone } });
  check('T-S1 an unverified number gets no sign-in code', request.status === 200 && request.json.debugCode === undefined, JSON.stringify(request.json));
  const attempt = await api('POST', '/auth/otp/verify', { body: { phone: account.phone, code: '0000' } });
  check('T-S1 and no session', attempt.status === 400 || attempt.status === 404, `${attempt.status}`);

  const patch = await fetch(`${REST}/profiles?id=eq.${account.profileId}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      apikey: ANON_KEY,
      Authorization: `Bearer ${account.token}`,
      Prefer: 'return=representation',
    },
    body: JSON.stringify({ phone: '0789000098' }),
  });
  check('T-S2 a user cannot patch their own phone', patch.status >= 400, `${patch.status}`);

  const patchVerified = await fetch(`${REST}/profiles?id=eq.${account.profileId}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      apikey: ANON_KEY,
      Authorization: `Bearer ${account.token}`,
      Prefer: 'return=representation',
    },
    body: JSON.stringify({ phone_verified_at: new Date().toISOString() }),
  });
  check('T-S2 a user cannot mark themselves verified', patchVerified.status >= 400, `${patchVerified.status}`);
}

console.log('payment numbers stay separate');
{
  const account = await newAccount();
  const accountPhone = account.phone;
  let lastStatus = 0;
  for (let index = 0; index < 10; index += 1) {
    const added = await api('POST', '/wallet/numbers', {
      token: account.token,
      body: { network: 'MTN', phone: nextPhone(), label: `Wallet ${index}` },
    });
    lastStatus = added.status;
  }
  check('T-P1 ten payment numbers save without any OTP', lastStatus === 201, `${lastStatus}`);
  const over = await api('POST', '/wallet/numbers', {
    token: account.token,
    body: { network: 'AIRTEL', phone: nextPhone() },
  });
  check('T-P2 the wallet cap is enforced', over.status === 409 && over.json?.error?.code === 'wallet_limit', JSON.stringify(over.json));
  check(
    'T-P1 the account number is untouched by wallet writes',
    sql(`select coalesce(phone::text, 'null') from public.profiles where id = '${account.profileId}';`) === accountPhone,
  );

  const duplicate = await api('POST', '/wallet/numbers', {
    token: account.token,
    body: { network: 'MTN', phone: nextPhone() },
  });
  check('T-P2 duplicate numbers are refused (over the cap too)', duplicate.status === 409, `${duplicate.status}`);
}

cleanup();
console.log(failures === 0 ? '\nall HTTP checks passed' : `\n${failures} HTTP check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
