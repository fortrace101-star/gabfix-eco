// S-1: staff-created bookings for people without the app.
//
// Staff with the `create_bookings` capability (admin, manager, customer_relations,
// sales_operator) can create a booking on behalf of a customer. They can pick an
// existing customer by id, or send a name and phone to find/create an offline
// customer profile (a profile with no auth user) for someone who has no app account.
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
const FIXED_SERVICE = 'carpet-clean';

const state = {
  deskToken: '',
  salesToken: '',
  techToken: '',
  customerToken: '',
  customerUserId: '',
  customerProfileId: '',
  bookingIds: [],
  customerIds: [],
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
  const response = await fetch(`${SUPABASE_URL}/functions/v1/api${path}`, {
    method,
    headers: {
      Accept: 'application/json',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(key ? { 'Idempotency-Key': key } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await json(response) };
}

async function rest(path, { token = SERVICE_KEY, method = 'GET', body, prefer } = {}) {
  const headers = {
    ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    ...(prefer ? { Prefer: prefer } : {}),
  };
  if (token === SERVICE_KEY) {
    headers.apikey = SERVICE_KEY;
    headers.Authorization = `Bearer ${SERVICE_KEY}`;
  } else {
    headers.Authorization = `Bearer ${token}`;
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
  return { token: data?.access_token ?? '', userId: data?.user?.id ?? '' };
}

/** A future weekday start that does not collide with the seeded windows. */
function bookableStart(minOffset) {
  const now = new Date();
  for (let offset = minOffset; offset < minOffset + 14; offset += 1) {
    const day = new Date(now.getTime() + offset * 86_400_000);
    const weekday = day.getUTCDay();
    if (weekday >= 1 && weekday <= 6) return `${day.toISOString().slice(0, 10)}T10:00:00+03:00`;
  }
  throw new Error('No bookable weekday found');
}

before(async () => {
  state.deskToken = (await signIn('desk@gabfix.ug')).token;
  state.salesToken = (await signIn('sales@gabfix.ug')).token;
  state.techToken = (await signIn('tech1@gabfix.ug')).token;
  const customer = await signIn('customer@gabfix.ug');
  state.customerToken = customer.token;
  state.customerUserId = customer.userId;
  const profile = await rest(`/profiles?select=id&auth_user_id=eq.${state.customerUserId}`);
  state.customerProfileId = profile.body[0].id;
  assert.ok(state.deskToken && state.salesToken && state.techToken, 'seed tokens missing');
});

after(async () => {
  for (const id of state.bookingIds) await rest(`/bookings?id=eq.${id}`, { method: 'DELETE' });
  for (const id of state.customerIds) await rest(`/profiles?id=eq.${id}`, { method: 'DELETE' });
});

test('S-1: desk creates a booking for an existing customer', async () => {
  const r = await api('/bookings', {
    token: state.deskToken,
    method: 'POST',
    key: `s1-existing-${Date.now()}`,
    body: {
      customerId: state.customerProfileId,
      serviceSlug: FIXED_SERVICE,
      location: { street: 'Plot 22, S1 Test Road', area: 'Ntinda' },
      scheduledStart: bookableStart(9),
      clientTotal: 85_000,
    },
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  state.bookingIds.push(r.body.booking.id);

  const row = await rest(
    `/bookings?select=customer_id,source,status,created_by,customer_name,customer_phone&id=eq.${r.body.booking.id}`,
  );
  assert.equal(row.body[0].customer_id, state.customerProfileId);
  assert.equal(row.body[0].source, 'staff');
  // Fixed-price desk booking is confirmed at once; only quote services wait.
  assert.equal(row.body[0].status, 'confirmed');
  assert.ok(row.body[0].created_by, 'created_by should be the staff member');
  // Approvals reads these fields directly, so they must be frozen on the row.
  assert.equal(row.body[0].customer_name, 'Alice Customer');
  assert.equal(row.body[0].customer_phone, '0700000008');
});

test('S-1: sales operator creates a booking, recorded as source=sales', async () => {
  // A phone that does not belong to any customer yet: the route should create an
  // offline customer profile (no auth user) for someone without the app.
  const phone = `07${String(Date.now()).slice(-8)}`;
  const r = await api('/bookings', {
    token: state.salesToken,
    method: 'POST',
    key: `s1-offline-${Date.now()}`,
    body: {
      customerName: 'Walk-in Customer',
      customerPhone: phone,
      serviceSlug: FIXED_SERVICE,
      location: { street: 'Plot 7, Offline Lane', area: 'Ntinda' },
      scheduledStart: bookableStart(10),
      clientTotal: 85_000,
    },
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  state.bookingIds.push(r.body.booking.id);

  const row = await rest(
    `/bookings?select=customer_id,source,status,customer_name,customer_phone&id=eq.${r.body.booking.id}`,
  );
  assert.equal(row.body[0].source, 'sales');
  assert.equal(row.body[0].status, 'confirmed');
  assert.equal(row.body[0].customer_name, 'Walk-in Customer');
  assert.equal(row.body[0].customer_phone, phone);
  const customerId = row.body[0].customer_id;
  state.customerIds.push(customerId);

  const profile = await rest(`/profiles?select=full_name,phone,role,auth_user_id&id=eq.${customerId}`);
  assert.equal(profile.body[0].full_name, 'Walk-in Customer');
  assert.equal(profile.body[0].phone, phone);
  assert.equal(profile.body[0].role, 'customer');
  assert.equal(profile.body[0].auth_user_id, null);
});

test('S-1: a technician cannot create a booking', async () => {
  const r = await api('/bookings', {
    token: state.techToken,
    method: 'POST',
    body: {
      customerId: state.customerProfileId,
      serviceSlug: FIXED_SERVICE,
      location: { street: 'Plot 9, No Access Road', area: 'Ntinda' },
      scheduledStart: bookableStart(11),
      clientTotal: 85_000,
    },
  });
  assert.equal(r.status, 403, JSON.stringify(r.body));
  assert.equal(r.body.error.code, 'customer_only');
});

test('S-1: a customer booking ignores a supplied customerId', async () => {
  const r = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    key: `s1-customer-ignored-${Date.now()}`,
    body: {
      customerId: '11111111-1111-4111-8111-333333333333', // desk profile id, not a customer
      serviceSlug: FIXED_SERVICE,
      addressId: '33333333-3333-4333-8333-333333333333',
      scheduledStart: bookableStart(12),
      clientTotal: 85_000,
    },
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  state.bookingIds.push(r.body.booking.id);

  const row = await rest(`/bookings?select=customer_id&id=eq.${r.body.booking.id}`);
  assert.equal(row.body[0].customer_id, state.customerProfileId);
});
