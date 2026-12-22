// L1 / S-2: guest link revoke.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

const SUPABASE_URL = (process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321').replace(/\/$/, '');
const ANON_KEY = process.env.SUPABASE_ANON_KEY ?? 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';
const PASSWORD = process.env.GABFIX_SEED_PASSWORD ?? 'gabfix2026';
const SEED_ADDRESS = '33333333-3333-4333-8333-333333333333';

const state = { deskToken: '', bookingId: '' };

async function json(r) { const t = await r.text(); if (!t) return null; try { return JSON.parse(t); } catch { return t; } }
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
  else { headers.Authorization = `Bearer ${token}`; }
  const r = await fetch(`${SUPABASE_URL}/rest/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await json(r) };
}
async function signIn(email) {
  const r = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD }) });
  const b = await json(r); return b?.access_token ?? '';
}

before(async () => {
  state.deskToken = await signIn('desk@gabfix.ug');
  assert.ok(state.deskToken, 'desk token missing');
  // create a booking via service role
  const cust = await rest('/profiles?select=id&role=eq.customer&limit=1');
  const customerId = cust.body[0].id;
  const at = new Date(Date.now() + 3*86400000).toISOString().slice(0,10) + 'T10:00:00+03:00';
  const c = await rest('/bookings', { method: 'POST', prefer: 'return=representation', body: { customer_id: customerId, address_id: SEED_ADDRESS, source: 'staff', status: 'confirmed', technicians_needed: 1, scheduled_start: at, scheduled_end: new Date(new Date(at).getTime()+5400000).toISOString(), total_price: 85000 } });
  assert.equal(c.status, 201, JSON.stringify(c.body));
  state.bookingId = c.body[0].id;
  state.reference = c.body[0].reference;
});

after(async () => {
  if (state.bookingId) await rest(`/bookings?id=eq.${state.bookingId}`, { method: 'DELETE' });
});

test('create a guest link', async () => {
  const r = await api(`/bookings/${state.bookingId}/guest-link`, { token: state.deskToken, method: 'POST' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.ok(r.body.guestLink.token, 'token missing');
  // The link points at the host this request ran on (localhost in tests), not gabfix.ug.
  const link = r.body.guestLink;
  assert.ok(link.url, 'url missing');
  assert.ok(link.url.startsWith(`${SUPABASE_URL}/functions/v1/api/guest/`), link.url);
  assert.ok(!link.url.includes('gabfix.ug'), link.url);
  // The generated localhost URL actually opens the guest page (not just a string).
  const page = await fetch(link.url);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.ok(html.includes(state.reference), 'guest page should show the booking reference');
});

test('revoke a guest link', async () => {
  const r = await api(`/bookings/${state.bookingId}/guest-link`, { token: state.deskToken, method: 'DELETE' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.revoked, true);
});

test('revoke again is idempotent', async () => {
  const r = await api(`/bookings/${state.bookingId}/guest-link`, { token: state.deskToken, method: 'DELETE' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
});

test('revoke non-existent link returns 404', async () => {
  // create a new booking without a guest link
  const cust = await rest('/profiles?select=id&role=eq.customer&limit=1');
  const customerId = cust.body[0].id;
  const at = new Date(Date.now() + 4*86400000).toISOString().slice(0,10) + 'T10:00:00+03:00';
  const c = await rest('/bookings', { method: 'POST', prefer: 'return=representation', body: { customer_id: customerId, address_id: SEED_ADDRESS, source: 'staff', status: 'confirmed', technicians_needed: 1, scheduled_start: at, scheduled_end: new Date(new Date(at).getTime()+5400000).toISOString(), total_price: 85000 } });
  const bookingId = c.body[0].id;
  const r = await api(`/bookings/${bookingId}/guest-link`, { token: state.deskToken, method: 'DELETE' });
  assert.equal(r.status, 404, JSON.stringify(r.body));
  await rest(`/bookings?id=eq.${bookingId}`, { method: 'DELETE' });
});

test('non-desk role cannot revoke', async () => {
  const custToken = await signIn('customer@gabfix.ug');
  // create a booking + guest link
  const cust = await rest('/profiles?select=id&role=eq.customer&limit=1');
  const customerId = cust.body[0].id;
  const at = new Date(Date.now() + 5*86400000).toISOString().slice(0,10) + 'T10:00:00+03:00';
  const c = await rest('/bookings', { method: 'POST', prefer: 'return=representation', body: { customer_id: customerId, address_id: SEED_ADDRESS, source: 'staff', status: 'confirmed', technicians_needed: 1, scheduled_start: at, scheduled_end: new Date(new Date(at).getTime()+5400000).toISOString(), total_price: 85000 } });
  const bookingId = c.body[0].id;
  await api(`/bookings/${bookingId}/guest-link`, { token: state.deskToken, method: 'POST' });
  const r = await api(`/bookings/${bookingId}/guest-link`, { token: custToken, method: 'DELETE' });
  assert.equal(r.status, 403, JSON.stringify(r.body));
  await rest(`/bookings?id=eq.${bookingId}`, { method: 'DELETE' });
});
