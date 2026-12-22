// Booking state machine transition tests (E1).
// Runs against the local Supabase stack (supabase start + functions serve api).
//   cd backend && node --env-file-if-exists=supabase/.env.local --test --test-concurrency=1 tests/booking-transitions.test.mjs

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

const SUPABASE_URL = (process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321').replace(/\/$/, '');
const ANON_KEY =
  process.env.SUPABASE_ANON_KEY ??
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const SERVICE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ??
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';
const PASSWORD = process.env.GABFIX_SEED_PASSWORD ?? 'gabfix2026';
const SEED_ADDRESS = '33333333-3333-4333-8333-333333333333';

const state = {
  customerProfileId: '',
  managerToken: '',
  deskToken: '',
  techToken: '',
  techId: '',
  bookingIds: [],
};

async function json(response) { const t = await response.text(); if (!t) return null; try { return JSON.parse(t); } catch { return t; } }
async function api(path, { token, method = 'GET', body } = {}) {
  const r = await fetch(`${SUPABASE_URL}/functions/v1/api${path}`, {
    method, headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, body: await json(r) };
}
async function rest(path, { token = SERVICE_KEY, method = 'GET', body, prefer } = {}) {
  const headers = { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(prefer ? { Prefer: prefer } : {}) };
  if (token === SERVICE_KEY) { headers.apikey = SERVICE_KEY; headers.Authorization = `Bearer ${SERVICE_KEY}`; }
  else if (token) { headers.Authorization = `Bearer ${token}`; }
  else { headers.apikey = ANON_KEY; }
  const r = await fetch(`${SUPABASE_URL}/rest/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await json(r) };
}
async function signIn(email) {
  const r = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  const b = await json(r);
  return { token: b?.access_token ?? '' };
}
function bookableStart(minOffset = 2) {
  const now = new Date();
  for (let o = minOffset; o < minOffset + 14; o++) {
    const day = new Date(now.getTime() + o * 86_400_000);
    const wd = day.getUTCDay();
    if (wd >= 1 && wd <= 6) {
      const c = `${day.toISOString().slice(0, 10)}T10:00:00+03:00`;
      return c;
    }
  }
  throw new Error('no bookable day');
}
async function createBooking(status = 'requested') {
  const at = bookableStart(2);
  const c = await rest('/bookings', {
    method: 'POST', prefer: 'return=representation',
    body: { customer_id: state.customerProfileId, address_id: SEED_ADDRESS, source: 'staff', status,
      technicians_needed: 1, scheduled_start: at, scheduled_end: new Date(new Date(at).getTime() + 5400000).toISOString(),
      total_price: 85000 },
  });
  assert.equal(c.status, 201, JSON.stringify(c.body));
  state.bookingIds.push(c.body[0].id);
  return c.body[0].id;
}

before(async () => {
  const health = await fetch(`${SUPABASE_URL}/functions/v1/api/health`);
  assert.equal(health.status, 200, 'API not serving');
  state.deskToken = (await signIn('desk@gabfix.ug')).token;
  state.managerToken = (await signIn('manager@gabfix.ug')).token;
  const tech = await signIn('tech1@gabfix.ug');
  state.techToken = tech.token;
  const me = await api('/me', { token: state.deskToken });
  // customer profile from seeded customer
  const cust = await signIn('customer@gabfix.ug');
  const cme = await fetch(`${SUPABASE_URL}/functions/v1/api/me`, { headers: { Authorization: `Bearer ${cust.token}` } });
  const cb = await json(cme);
  state.customerProfileId = cb?.profile?.id;
  assert.ok(state.customerProfileId, 'customer profile missing');
  const techRow = await rest('/technician_profiles?select=user_id&display_name=eq.Daniel%20Cleaner', { token: state.managerToken });
  state.techId = techRow.body?.[0]?.user_id;
  assert.ok(state.techId, 'tech missing');
});

after(async () => {
  for (const id of state.bookingIds) {
    await rest(`/bookings?id=eq.${id}`, { method: 'DELETE' });
  }
});

async function assign(bookingId) {
  const a = await rest('/rpc/assign_booking_team', { token: state.managerToken, method: 'POST', body: { p_booking: bookingId, p_lead_technician: state.techId, p_helper_technicians: [] } });
  assert.equal(a.status, 200, JSON.stringify(a.body));
}
async function statusOf(bookingId) {
  const r = await rest(`/bookings?id=eq.${bookingId}&select=status`, { token: state.managerToken });
  return r.body?.[0]?.status;
}

test('happy path: requested -> confirmed -> on_the_way -> in_progress -> completed', async () => {
  const id = await createBooking('requested');
  const conf = await rest('/rpc/confirm_booking', { token: state.managerToken, method: 'POST', body: { p_booking: id, p_note: 'ok' } });
  assert.equal(conf.status, 200, JSON.stringify(conf.body));
  assert.equal(await statusOf(id), 'confirmed');

  await assign(id);
  const otw = await rest('/rpc/set_booking_on_the_way', { token: state.techToken, method: 'POST', body: { p_booking: id } });
  assert.ok([200, 204].includes(otw.status), JSON.stringify(otw.body));
  assert.equal(await statusOf(id), 'on_the_way');

  const started = await rest('/rpc/start_job', { token: state.techToken, method: 'POST', body: { p_booking: id } });
  assert.ok([200, 204].includes(started.status), JSON.stringify(started.body));
  assert.equal(await statusOf(id), 'in_progress');

  const done = await rest('/rpc/complete_job', { token: state.techToken, method: 'POST', body: { p_booking: id, p_billed_hours: 2 } });
  assert.ok([200, 204].includes(done.status), JSON.stringify(done.body));
  assert.equal(await statusOf(id), 'completed');
});

test('confirm_booking rejects states outside requested/awaiting_confirmation', async () => {
  for (const s of ['confirmed', 'scheduled', 'on_the_way', 'in_progress', 'completed', 'cancelled']) {
    const id = await createBooking(s);
    const r = await rest('/rpc/confirm_booking', { token: state.managerToken, method: 'POST', body: { p_booking: id, p_note: 'x' } });
    assert.ok(r.status >= 400, `confirm should fail from ${s} but got ${r.status}`);
  }
});

test('cancel_booking works from pre-completion states and rejects completed/cancelled', async () => {
  for (const s of ['requested', 'awaiting_confirmation', 'confirmed', 'scheduled', 'on_the_way', 'in_progress']) {
    const id = await createBooking(s);
    const r = await rest('/rpc/cancel_booking', { token: state.managerToken, method: 'POST', body: { p_booking: id, p_reason: 'test', p_note: 'test' } });
    assert.equal(r.status, 200, `cancel from ${s} failed: ${JSON.stringify(r.body)}`);
    assert.equal(await statusOf(id), 'cancelled');
  }
  for (const s of ['completed', 'cancelled']) {
    const id = await createBooking(s);
    const r = await rest('/rpc/cancel_booking', { token: state.managerToken, method: 'POST', body: { p_booking: id, p_reason: 'test' } });
    assert.ok(r.status >= 400, `cancel should fail from ${s} but got ${r.status}`);
  }
});

test('set_booking_on_the_way rejects non-ready states', async () => {
  for (const s of ['requested', 'awaiting_confirmation', 'on_the_way', 'in_progress', 'completed', 'cancelled']) {
    const id = await createBooking(s);
    // assign tech so permission passes, then check state guard
    await assign(id).catch(() => {});
    const r = await rest('/rpc/set_booking_on_the_way', { token: state.techToken, method: 'POST', body: { p_booking: id } });
    assert.ok(r.status >= 400, `on_the_way should fail from ${s} but got ${r.status}`);
  }
});

test('start_job requires on_the_way or scheduled', async () => {
  for (const s of ['requested', 'awaiting_confirmation', 'confirmed', 'on_the_way', 'in_progress', 'completed', 'cancelled']) {
    // on_the_way and scheduled are valid, test the rest
  }
  for (const s of ['requested', 'awaiting_confirmation', 'confirmed', 'in_progress', 'completed', 'cancelled']) {
    const id = await createBooking(s);
    await assign(id).catch(() => {});
    const r = await rest('/rpc/start_job', { token: state.techToken, method: 'POST', body: { p_booking: id } });
    assert.ok(r.status >= 400, `start_job should fail from ${s} but got ${r.status}`);
  }
});

test('complete_job requires in_progress', async () => {
  for (const s of ['requested', 'awaiting_confirmation', 'confirmed', 'scheduled', 'on_the_way', 'completed', 'cancelled']) {
    const id = await createBooking(s);
    await assign(id).catch(() => {});
    const r = await rest('/rpc/complete_job', { token: state.techToken, method: 'POST', body: { p_booking: id, p_billed_hours: 1 } });
    assert.ok(r.status >= 400, `complete_job should fail from ${s} but got ${r.status}`);
  }
});

test('completed booking refuses all further transitions', async () => {
  const id = await createBooking('completed');
  const conf = await rest('/rpc/confirm_booking', { token: state.managerToken, method: 'POST', body: { p_booking: id, p_note: 'x' } });
  assert.ok(conf.status >= 400);
  const cancel = await rest('/rpc/cancel_booking', { token: state.managerToken, method: 'POST', body: { p_booking: id, p_reason: 'x' } });
  assert.ok(cancel.status >= 400);
  const otw = await rest('/rpc/set_booking_on_the_way', { token: state.techToken, method: 'POST', body: { p_booking: id } });
  assert.ok(otw.status >= 400);
  const start = await rest('/rpc/start_job', { token: state.techToken, method: 'POST', body: { p_booking: id } });
  assert.ok(start.status >= 400);
  const done = await rest('/rpc/complete_job', { token: state.techToken, method: 'POST', body: { p_booking: id, p_billed_hours: 1 } });
  assert.ok(done.status >= 400);
});
