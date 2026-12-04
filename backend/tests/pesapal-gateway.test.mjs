// Pesapal gateway contract tests.
//
// These exercise the real Pesapal provider path (hosted checkout, IPN reply shape,
// reconcile). They are skipped automatically when the served function is NOT in
// pesapal mode (e.g. the default `npm test` run with PAYMENT_PROVIDER=fake), so
// they never break the 15 fake-provider contract tests.
//
// To run them: set PAYMENT_PROVIDER=pesapal in backend/supabase/.env.local,
// restart `supabase functions serve --env-file supabase/.env.local --no-verify-jwt`,
// then `PAYMENT_PROVIDER=pesapal npm test` (or run just this file).
//
// Amount-mismatch settlement is not integration-testable (it needs a mocked
// gateway response) and is covered by the applyGatewayEvent code path instead.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

const SUPABASE_URL = (process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321').replace(/\/$/, '');
const API_URL = (process.env.GABFIX_API_URL ?? `${SUPABASE_URL}/functions/v1/api`).replace(/\/$/, '');
const ANON_KEY =
  process.env.SUPABASE_ANON_KEY ??
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const SERVICE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ??
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';
const PASSWORD = process.env.GABFIX_SEED_PASSWORD ?? 'gabfix2026';

const state = {
  customerToken: '',
  customerProfileId: '',
  deskToken: '',
  bookingId: '',
  intentId: '',
  trackingId: '',
  pesapalMode: false,
};

const json = async (response) => {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

async function api(path, { token, method = 'GET', body, key } = {}) {
  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      Accept: 'application/json',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(key ? { 'Idempotency-Key': key } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await json(response), headers: response.headers };
}

async function rest(path, { token = SERVICE_KEY, method = 'GET', body, prefer } = {}) {
  const headers = {
    ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    ...(prefer ? { Prefer: prefer } : {}),
  };
  if (token === SERVICE_KEY) {
    headers.apikey = SERVICE_KEY;
    headers.Authorization = `Bearer ${SERVICE_KEY}`;
  } else if (token) {
    headers.Authorization = `Bearer ${token}`;
  } else {
    headers.apikey = ANON_KEY;
  }
  const response = await fetch(`${SUPABASE_URL}/rest/v1${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await json(response) };
}

async function signIn(email) {
  const response = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  const data = await json(response);
  assert.equal(response.status, 200, `sign-in failed for ${email}: ${JSON.stringify(data)}`);
  return { token: data.access_token, userId: data.user?.id ?? '' };
}

before(async () => {
  const health = await fetch(`${API_URL}/health`);
  assert.equal(health.status, 200, `API is not serving at ${API_URL}`);

  const customer = await signIn('customer@gabfix.ug');
  state.customerToken = customer.token;
  const profile = await rest(`/profiles?select=id&auth_user_id=eq.${customer.userId}`);
  assert.equal(profile.status, 200);
  state.customerProfileId = Array.isArray(profile.body) ? profile.body[0]?.id : profile.body?.id;
  assert.ok(state.customerProfileId, 'customer profile id missing');

  state.deskToken = (await signIn('desk@gabfix.ug')).token;

  // Create a booking + a real payment intent. In pesapal mode this returns a
  // pending intent with a checkoutUrl + order_tracking_id; in fake mode it
  // settles instantly with no checkoutUrl (tests then skip).
  const start = new Date(Date.now() + 5 * 86_400_000);
  const inserted = await rest('/bookings', {
    method: 'POST',
    prefer: 'return=representation',
    body: {
      customer_id: state.customerProfileId,
      status: 'confirmed',
      scheduled_start: start.toISOString(),
      scheduled_end: new Date(start.getTime() + 3_600_000).toISOString(),
      total_price: 100_000,
      customer_name: 'Pesapal Contract Customer',
      customer_phone: '+256700000001',
    },
  });
  assert.equal(inserted.status, 201, JSON.stringify(inserted.body));
  state.bookingId = inserted.body[0].id;

  const intent = await api(`/bookings/${state.bookingId}/payments/intents`, {
    token: state.customerToken,
    method: 'POST',
    body: { amount: 2_000, method: 'mtn_momo', kind: 'deposit' },
  });
  assert.equal(intent.status, 201, JSON.stringify(intent.body));
  state.intentId = intent.body.intent.id;
  state.trackingId = intent.body.intent.providerReference ?? intent.body.intent.provider_reference ?? '';
  state.pesapalMode = Boolean(intent.body.intent.checkoutUrl || intent.body.intent.checkout_url);
});

after(async () => {
  if (state.bookingId) {
    await rest(`/payment_intents?booking_id=eq.${state.bookingId}`, { method: 'DELETE' });
    await rest(`/payments?booking_id=eq.${state.bookingId}`, { method: 'DELETE' });
    await rest(`/bookings?id=eq.${state.bookingId}`, { method: 'DELETE' });
  }
});

function skipIfFake(t) {
  if (!state.pesapalMode) {
    t.skip('served function is not in pesapal mode');
    return true;
  }
  return false;
}

test('pesapal: created intent is pending with a checkoutUrl', async (t) => {
  if (skipIfFake(t)) return;
  const got = await api(`/payments/intents/${state.intentId}`, { token: state.customerToken });
  assert.equal(got.status, 200, JSON.stringify(got.body));
  assert.equal(got.body.intent.status, 'pending');
  assert.ok(got.body.intent.checkoutUrl || got.body.intent.checkout_url, 'checkoutUrl missing');
  assert.ok(state.trackingId, 'providerReference (order_tracking_id) missing');
});

test('pesapal: IPN GET with an unknown tracking id returns 500 reply shape', async (t) => {
  if (skipIfFake(t)) return;
  const res = await fetch(`${API_URL}/payments/pesapal/ipn?OrderTrackingId=00000000-0000-0000-0000-000000000000&OrderMerchantReference=00000000-0000-0000-0000-000000000000`, {
    method: 'GET',
  });
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.orderNotificationType, 'IPNCHANGE');
  assert.equal(body.status, 500);
});

test('pesapal: IPN GET with the real tracking id returns 200 reply shape', async (t) => {
  if (skipIfFake(t)) return;
  const res = await fetch(`${API_URL}/payments/pesapal/ipn?OrderTrackingId=${encodeURIComponent(state.trackingId)}&OrderMerchantReference=${encodeURIComponent(state.intentId)}`, {
    method: 'GET',
  });
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  assert.equal(body.orderNotificationType, 'IPNCHANGE');
  assert.equal(body.orderTrackingId, state.trackingId);
  assert.equal(body.orderMerchantReference, state.intentId);
  assert.equal(body.status, 200);
});

test('pesapal: IPN POST form-encoded with the real tracking id returns 200 reply shape', async (t) => {
  if (skipIfFake(t)) return;
  const params = new URLSearchParams();
  params.set('OrderTrackingId', state.trackingId);
  params.set('OrderMerchantReference', state.intentId);
  const res = await fetch(`${API_URL}/payments/pesapal/ipn`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  assert.equal(body.orderNotificationType, 'IPNCHANGE');
  assert.equal(body.orderTrackingId, state.trackingId);
  assert.equal(body.orderMerchantReference, state.intentId);
  assert.equal(body.status, 200);
});

test('pesapal: IPN POST with no tracking id returns 500 reply shape', async (t) => {
  if (skipIfFake(t)) return;
  const res = await fetch(`${API_URL}/payments/pesapal/ipn`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'foo=bar',
  });
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.orderNotificationType, 'IPNCHANGE');
  assert.equal(body.status, 500);
});

test('pesapal: return route renders the handoff page', async (t) => {
  if (skipIfFake(t)) return;
  const res = await fetch(`${API_URL}/payments/pesapal/return/${state.intentId}`, { method: 'GET' });
  const text = await res.text();
  assert.equal(res.status, 200);
  assert.match(text, /Returning to Gabfix/);
});

test('pesapal: reconcile by desk keeps pending (status_code 0) without throwing', async (t) => {
  if (skipIfFake(t)) return;
  const res = await api(`/payments/intents/${state.intentId}/reconcile`, {
    token: state.deskToken,
    method: 'POST',
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.intent.status, 'pending', JSON.stringify(res.body));
});

test('pesapal: reconcile by customer is forbidden', async (t) => {
  if (skipIfFake(t)) return;
  const res = await api(`/payments/intents/${state.intentId}/reconcile`, {
    token: state.customerToken,
    method: 'POST',
  });
  assert.equal(res.status, 403, JSON.stringify(res.body));
});

test('pesapal: reconcile unknown intent is 404', async (t) => {
  if (skipIfFake(t)) return;
  const res = await api('/payments/intents/00000000-0000-0000-0000-000000000000/reconcile', {
    token: state.deskToken,
    method: 'POST',
  });
  assert.equal(res.status, 404, JSON.stringify(res.body));
});

test('pesapal: amount mismatch settlement is not integration-testable', async (t) => {
  t.skip('requires a mocked gateway response; covered by applyGatewayEvent code path');
});
