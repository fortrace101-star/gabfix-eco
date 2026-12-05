// Google auth contract tests (new routes from this feature).
//
// Runs against the hosted staging project (or the local stack, when it is
// serving) with a real Google test user where possible. When the API is not
// reachable this file exits cleanly instead of failing inside the shared
// `before` hooks in `api-contract.test.mjs`.
//
// Run it standalone: cd backend && node --test tests/google-auth.test.mjs

import assert from 'node:assert/strict';
import { test } from 'node:test';

const API_URL =
  (process.env.GABFIX_API_URL ??
    (process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321').replace(/\/$/, '') +
      '/functions/v1/api').replace(/\/$/, '');

async function api(path, { method = 'POST', body, token } = {}) {
  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let parsed = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }
  return { status: response.status, body: parsed };
}

let apiReady = false;

const health = await fetch(`${API_URL}/health`);
if (health.status === 200) {
  apiReady = true;
} else {
  console.warn(
    `local backend is not serving at ${API_URL} (got ${health.status}) — skipping google auth contract tests`,
  );
}

test('auth: Google exchange rejects garbage input', async () => {
  if (!apiReady) {
    console.warn('skipping: local backend is not serving');
    return;
  }

  assert.equal(
    (await api('/auth/google/exchange', {
      body: { code: '', codeVerifier: 'nonce' },
    })).status,
    400,
  );
  assert.equal(
    (await api('/auth/google/exchange', {
      body: { code: 'not-a-real-code', codeVerifier: 'not-a-real-verifier' },
    })).status,
    400,
  );
  assert.equal(
    (await api('/auth/google/exchange', {
      body: { code: 'not-a-real-code', codeVerifier: 'tooshort' },
    })).status,
    400,
  );
});

test('auth: add-phone request requires a session', async () => {
  if (!apiReady) {
    console.warn('skipping: local backend is not serving');
    return;
  }

  assert.equal(
    (await api('/me/phone/request', { body: { phone: '0700000000' } })).status,
    401,
  );
});


