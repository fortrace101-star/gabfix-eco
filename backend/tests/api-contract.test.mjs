// Gabfix API contract + RLS tests.
//
// Runs against the local Supabase stack (supabase start + functions serve api).
//   cd backend && npm test
// or directly: node --test backend/tests/api-contract.test.mjs
//
// Every fixture is removed in `after`; seed rows (Alice, desk, GBX-* bookings)
// are never modified.

import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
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
const SEED_ADDRESS = '33333333-3333-4333-8333-333333333333';
const FIXED_SERVICE = 'carpet-clean';

const state = {
  customerToken: '',
  customerProfileId: '',
  deskToken: '',
  managerToken: '',
  otherToken: '',
  otherUserId: '',
  bookingId: '',
  paymentBookingId: '',
  shortBookingId: '',
  promoBookingId: '',
  promoId: '',
  dashboardPromoId: '',
  quotePromoId: '',
  scopePromoIds: [],
  scopeBookingIds: [],
  quoteBookingId: '',
  quoteId: '',
  turnaroundBookingIds: [],
  trackingBookingIds: [],
  trackingAddressIds: [],
  receiptBookingId: '',
  guestBookingId: '',
  mediaIds: [],
  receiptIds: [],
  notificationIds: [],
  supportMessageIds: [],
  supportConversationIds: [],
  referralIds: [],
  otpPhones: [],
  laundryToken: '',
  laundryOrderIds: [],
  sessionDevices: [],
  walletNumberId: '',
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

async function api(path, { token, method = 'GET', body, key, deviceId, platform } = {}) {
  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      Accept: 'application/json',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(key ? { 'Idempotency-Key': key } : {}),
      ...(deviceId ? { 'X-Device-Id': deviceId } : {}),
      ...(platform ? { 'X-Device-Platform': platform } : {}),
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
    // Service-role / admin path: send both apikey and Bearer so the request
    // works regardless of whether the keys are real Supabase API keys (where
    // apikey takes precedence) or fixture JWTs (where Bearer takes precedence).
    headers.apikey = SERVICE_KEY;
    headers.Authorization = `Bearer ${SERVICE_KEY}`;
  } else if (token) {
    // User token path: RLS applies with the user's role. Send only the Bearer
    // so the user's JWT drives RLS; do not send apikey which would override it.
    headers.Authorization = `Bearer ${token}`;
  } else {
    // Truly anonymous (rare): no auth headers, Supabase falls back to anon.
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

/** Seeded bookings that occupy fixed windows relative to now. The booking tests
 * need a slot that is genuinely free against this checkout's seed, so the
 * bookable helper skips any window that already has a seeded booking on it.
 *
 * The seed in this checkout places GBX-DUE1 at today 09:00-11:00, GBX-LEAD at
 * today 14:00-16:00, and GBX-WAIT two days out at 09:00-11:00. Anything inside
 * those windows (or on a past date) is avoided.
 */
const SEED_WINDOWS = (() => {
  const now = new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const day = (offset) => new Date(today.getTime() + offset * 86_400_000);
  return [
    { start: day(0).getTime() + 9 * 3600_000, end: day(0).getTime() + 11 * 3600_000 },
    { start: day(0).getTime() + 14 * 3600_000, end: day(0).getTime() + 16 * 3600_000 },
    { start: day(2).getTime() + 9 * 3600_000, end: day(2).getTime() + 11 * 3600_000 },
  ];
})();

function collidesSlot(dateISO) {
  const slotStart = Date.parse(dateISO);
  const slotEnd = slotStart + 2 * 3600_000; // carpet-clean fixed bookings are 90 minutes
  for (const w of SEED_WINDOWS) {
    if (slotStart < w.end && slotEnd > w.start) return true;
  }
  return false;
}

/** Next bookable weekday at 10:00 that does not collide with seeded windows. */
function bookableStart(minOffset = 2) {
  const now = new Date();
  for (let offset = minOffset; offset < minOffset + 14; offset += 1) {
    const day = new Date(now.getTime() + offset * 86_400_000);
    const weekday = day.getUTCDay();
    if (weekday >= 1 && weekday <= 6) {
      const candidate = `${day.toISOString().slice(0, 10)}T10:00:00+03:00`;
      if (!collidesSlot(candidate)) return candidate;
    }
  }
  throw new Error('No bookable weekday found');
}

/**
 * Booking.md fixtures (Section 10): a throwaway category with two services, the form
 * versions published against it and every booking the form tests create.
 */
const formFixtures = {
  categoryId: '',
  categorySlug: `contract-forms-${Date.now()}`,
  serviceIds: [],
  serviceSlugs: [],
  bookingIds: [],
};
before(async () => {
  const health = await fetch(`${API_URL}/health`);
  assert.equal(health.status, 200, `API is not serving at ${API_URL}`);
  const customer = await signIn('customer@gabfix.ug');
  state.customerToken = customer.token;
  state.deskToken = (await signIn('desk@gabfix.ug')).token;
  state.managerToken = (await signIn('manager@gabfix.ug')).token;
  state.laundryToken = (await signIn('laundry@gabfix.ug')).token;

  const email = `contract-${Date.now()}@gabfix.test`;
  const created = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: 'POST',
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email, password: PASSWORD, email_confirm: true }),
  });
  const user = await json(created);
  assert.equal(created.status, 200, `could not create the second customer: ${JSON.stringify(user)}`);
  state.otherUserId = user.id;
  state.otherToken = (await signIn(email)).token;

  const me = await api('/me', { token: state.customerToken });
  assert.equal(me.status, 200);
  state.customerProfileId = me.body.profile.id;
});

after(async () => {
  // Booking.md fixtures: bookings first (their snapshots cascade), then definitions.
  for (const id of formFixtures.bookingIds) {
    await rest(`/bookings?id=eq.${id}`, { method: 'DELETE' });
  }
  for (const id of formFixtures.serviceIds) {
    await rest(`/service_form_definitions?service_id=eq.${id}`, { method: 'DELETE' });
    await rest(`/services?id=eq.${id}`, { method: 'DELETE' });
  }
  if (formFixtures.categoryId) {
    await rest(`/service_form_definitions?category_id=eq.${formFixtures.categoryId}`, { method: 'DELETE' });
    await rest(`/categories?id=eq.${formFixtures.categoryId}`, { method: 'DELETE' });
  }
  // W7 probe devices: the rows cascade with the profile, but the probe devices are on
  // seeded customers, so they are removed explicitly.
  for (const deviceId of state.sessionDevices) {
    await rest(`/device_sessions?device_id=eq.${encodeURIComponent(deviceId)}`, { method: 'DELETE' });
    await rest(`/login_events?device_id=eq.${encodeURIComponent(deviceId)}`, { method: 'DELETE' });
  }
  if (state.walletNumberId) {
    await rest(`/saved_wallet_numbers?id=eq.${state.walletNumberId}`, { method: 'DELETE' });
  }
  for (const id of state.laundryOrderIds) {
    // Payments and lines cascade from the order, so one delete leaves no probe rows.
    await rest(`/laundry_orders?id=eq.${id}`, { method: 'DELETE' });
  }
  for (const id of [state.paymentBookingId, state.shortBookingId]) {
    if (!id) continue;
    // Intents point at payments, so clear them before the booking cascade.
    await rest(`/payment_intents?booking_id=eq.${id}`, { method: 'DELETE' });
    await rest(`/bookings?id=eq.${id}`, { method: 'DELETE' });
  }
  if (state.quoteId) {
    await rest(`/quotes?id=eq.${state.quoteId}`, { method: 'DELETE' });
  }
  if (state.quoteBookingId) {
    await rest(`/bookings?id=eq.${state.quoteBookingId}`, { method: 'DELETE' });
  }
  for (const id of state.turnaroundBookingIds) {
    await rest(`/bookings?id=eq.${id}`, { method: 'DELETE' });
  }
  for (const id of state.trackingBookingIds) {
    await rest(`/technician_locations?booking_id=eq.${id}`, { method: 'DELETE' });
    await rest(`/bookings?id=eq.${id}`, { method: 'DELETE' });
  }
  for (const id of state.trackingAddressIds) {
    await rest(`/addresses?id=eq.${id}`, { method: 'DELETE' });
  }
  if (state.receiptBookingId) {
    await rest(`/payments?booking_id=eq.${state.receiptBookingId}`, { method: 'DELETE' });
    await rest(`/bookings?id=eq.${state.receiptBookingId}`, { method: 'DELETE' });
  }
  if (state.guestBookingId) {
    // Guest links and feedback cascade from the booking.
    await rest(`/bookings?id=eq.${state.guestBookingId}`, { method: 'DELETE' });
  }
  if (state.promoBookingId) {
    await rest(`/bookings?id=eq.${state.promoBookingId}`, { method: 'DELETE' });
  }
  if (state.promoId) {
    await rest(`/promo_codes?id=eq.${state.promoId}`, { method: 'DELETE' });
  }
  for (const id of [state.dashboardPromoId, state.quotePromoId]) {
    if (id) await rest(`/promo_codes?id=eq.${id}`, { method: 'DELETE' });
  }
  for (const id of state.scopeBookingIds) {
    await rest(`/bookings?id=eq.${id}`, { method: 'DELETE' });
  }
  for (const id of state.scopePromoIds) {
    await rest(`/promo_codes?id=eq.${id}`, { method: 'DELETE' });
  }
  if (state.bookingId) {
    // `booking_media` is not cascaded by the booking delete, so clear it first or
    // every run leaves pending rows behind and the media-validation test fails.
    await rest(`/booking_media?booking_id=eq.${state.bookingId}`, { method: 'DELETE' });
    await rest(`/bookings?id=eq.${state.bookingId}`, { method: 'DELETE' });
  }
  if (state.receiptIds.length > 0) {
    await rest(`/receipts?id=in.(${state.receiptIds.join(',')})`, { method: 'DELETE' });
  }
  if (state.notificationIds.length > 0) {
    await rest(`/notifications?id=in.(${state.notificationIds.join(',')})`, { method: 'DELETE' });
  }
  if (state.supportMessageIds.length > 0) {
    await rest(`/support_messages?id=in.(${state.supportMessageIds.join(',')})`, { method: 'DELETE' });
  }
  if (state.supportConversationIds.length > 0) {
    await rest(`/support_conversations?id=in.(${state.supportConversationIds.join(',')})`, {
      method: 'DELETE',
    });
  }
  for (const prefix of state.mediaIds) {
    await fetch(`${SUPABASE_URL}/storage/v1/object/booking-media`, {
      method: 'DELETE',
      headers: {
        apikey: SERVICE_KEY,
        Authorization: `Bearer ${SERVICE_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ prefixes: [prefix] }),
    });
  }
  if (state.otherUserId) {
    await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${state.otherUserId}`, {
      method: 'DELETE',
      headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
    });
  }
  if (state.referralIds.length > 0) {
    await rest(`/referral_credits?referral_id=in.(${state.referralIds.join(',')})`, {
      method: 'DELETE',
    });
    await rest(`/referrals?id=in.(${state.referralIds.join(',')})`, { method: 'DELETE' });
  }
  for (const phone of state.otpPhones) {
    const { body: profiles } = await rest(`/profiles?select=auth_user_id&phone=eq.${phone}`);
    for (const profile of profiles ?? []) {
      await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${profile.auth_user_id}`, {
        method: 'DELETE',
        headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
      });
    }
    await rest(`/phone_otp_codes?phone=eq.${phone}`, { method: 'DELETE' });
  }
});

test('health is public and /me needs a session', async () => {
  assert.deepEqual((await api('/health')).body, { ok: true, service: 'gabfix-api' });
  assert.equal((await api('/me')).status, 401);
  assert.equal((await api('/me', { token: 'not-a-token' })).status, 401);
});

test('places: proxied through the API and off without a Google key', async (t) => {
  assert.equal(
    (
      await api('/places/autocomplete', {
        method: 'POST',
        body: { input: 'Kampala', sessionToken: 'session-1' },
      })
    ).status,
    401,
  );

  // No GOOGLE_SERVER_API_KEY in the local env: the app falls back to its bundled places.
  if (process.env.GOOGLE_SERVER_API_KEY) {
    t.diagnostic('GOOGLE_SERVER_API_KEY is set in the local env; skipping the 503 fallback checks');
    return;
  }
  const autocomplete = await api('/places/autocomplete', {
    method: 'POST',
    token: state.customerToken,
    body: { input: 'Kampala', sessionToken: 'session-1' },
  });
  assert.equal(autocomplete.status, 503);
  assert.equal(autocomplete.body.error.code, 'places_unavailable');

  const details = await api('/places/ChIJN1t_tDeuEmsRUsoyG83frY4?session=session-1', {
    token: state.customerToken,
  });
  assert.equal(details.status, 503);
  assert.equal(details.body.error.code, 'places_unavailable');
});

test('auth: login accepts email or phone and rejects a wrong password', async () => {
  const byEmail = await api('/auth/login', {
    method: 'POST',
    body: { identifier: 'customer@gabfix.ug', password: PASSWORD },
  });
  assert.equal(byEmail.status, 200, JSON.stringify(byEmail.body));
  assert.ok(byEmail.body.accessToken);
  assert.ok(byEmail.body.refreshToken);
  assert.equal(byEmail.body.user.id, state.customerProfileId);
  assert.equal(byEmail.body.user.phone, '0700000008');

  const byPhone = await api('/auth/login', {
    method: 'POST',
    body: { identifier: '+256 700 000 008', password: PASSWORD },
  });
  assert.equal(byPhone.status, 200, JSON.stringify(byPhone.body));
  assert.equal(byPhone.body.user.id, state.customerProfileId);

  const wrong = await api('/auth/login', {
    method: 'POST',
    body: { identifier: 'customer@gabfix.ug', password: 'definitely-wrong' },
  });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.body.error.code, 'invalid_credentials');

  assert.equal((await api('/auth/login', { method: 'POST', body: {} })).status, 400);
});

test('auth: register, OTP verify and refresh produce a session', async () => {
  const phone = `07${String(Date.now()).slice(-8)}`;
  state.otpPhones.push(phone);

  const registered = await api('/auth/register', {
    method: 'POST',
    body: { name: 'Auth Contract', phone, password: PASSWORD },
  });
  assert.equal(registered.status, 201, JSON.stringify(registered.body));

  const duplicate = await api('/auth/register', {
    method: 'POST',
    body: { name: 'Auth Contract', phone, password: PASSWORD },
  });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.error.code, 'account_exists');

  // The password signs the new customer in, and the number is verified with that
  // session through /me/phone. SMS sign-in (/auth/otp) is for verified numbers only.
  const login = await api('/auth/login', {
    method: 'POST',
    body: { identifier: phone, password: PASSWORD },
  });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  assert.ok(login.body.accessToken);
  const token = login.body.accessToken;

  const requested = await api('/me/phone/request', {
    token,
    method: 'POST',
    body: { phone },
  });
  assert.equal(requested.status, 200, JSON.stringify(requested.body));
  assert.match(requested.body.debugCode ?? '', /^\d{4}$/, 'the local stack should echo a 4-digit OTP code');

  const wrongCode = await api('/me/phone/verify', {
    token,
    method: 'POST',
    body: { phone, code: requested.body.debugCode === '0000' ? '0001' : '0000' },
  });
  assert.equal(wrongCode.status, 400);
  assert.equal(wrongCode.body.error.code, 'invalid_code');

  const verified = await api('/me/phone/verify', {
    token,
    method: 'POST',
    body: { phone, code: requested.body.debugCode },
  });
  assert.equal(verified.status, 200, JSON.stringify(verified.body));
  assert.equal(verified.body.phoneVerified, true);
  const me = await api('/me', { token });
  assert.equal(me.status, 200, JSON.stringify(me.body));
  assert.equal(me.body.profile.phone, phone);
  assert.equal(me.body.profile.phoneVerified, true);

  // Now that the number is verified, SMS sign-in works and is throttled.
  const sms = await api('/auth/otp/request', { method: 'POST', body: { phone } });
  assert.equal(sms.status, 200, JSON.stringify(sms.body));
  assert.match(sms.body.debugCode ?? '', /^\d{4}$/);
  const throttled = await api('/auth/otp/request', { method: 'POST', body: { phone } });
  assert.equal(throttled.status, 429);

  const refreshed = await api('/auth/refresh', {
    method: 'POST',
    body: { refreshToken: login.body.refreshToken },
  });
  assert.equal(refreshed.status, 200, JSON.stringify(refreshed.body));
  assert.ok(refreshed.body.accessToken);

  assert.equal((await api('/auth/refresh', { method: 'POST', body: { refreshToken: 'nope' } })).status, 401);

  // The code is single-use. A replay now meets the already-verified guard, and
  // either way it never returns a session or marks anything new.
  const replay = await api('/me/phone/verify', {
    token,
    method: 'POST',
    body: { phone, code: requested.body.debugCode },
  });
  assert.ok([400, 409].includes(replay.status), JSON.stringify(replay.body));
  assert.equal(replay.body.error.code, 'already_verified');
});

test('booking media input is validated before any row is written', async () => {
  const base = {
    serviceSlug: FIXED_SERVICE,
    addressId: SEED_ADDRESS,
    scheduledStart: bookableStart(),
    clientTotal: 0,
  };
  const image = { clientId: 'a', kind: 'image', mimeType: 'image/jpeg', bytes: 1024 };

  const eleven = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    body: { ...base, media: Array.from({ length: 11 }, (_, index) => ({ ...image, clientId: `m${index}` })) },
  });
  assert.equal(eleven.status, 400);
  assert.equal(eleven.body.error.code, 'invalid_media');

  const bigVideo = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    body: {
      ...base,
      media: [{ clientId: 'v', kind: 'video', mimeType: 'video/mp4', bytes: 30 * 1024 * 1024, durationMs: 10_000 }],
    },
  });
  assert.equal(bigVideo.status, 400);
  assert.match(bigVideo.body.error.message, /25 MB/);

  const longVideo = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    body: { ...base, media: [{ clientId: 'v', kind: 'video', mimeType: 'video/mp4', bytes: 1024, durationMs: 60_000 }] },
  });
  assert.equal(longVideo.status, 400);
  assert.match(longVideo.body.error.message, /30 seconds/);

  const gif = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    body: { ...base, media: [{ clientId: 'g', kind: 'image', mimeType: 'image/gif', bytes: 1024 }] },
  });
  assert.equal(gif.status, 400);
  assert.equal(gif.body.error.code, 'invalid_media');

  const rows = await rest(`/booking_media?select=id&created_by=eq.${state.customerProfileId}`);
  assert.deepEqual(rows.body, [], 'a rejected request must not leave media rows behind');
});

test('form definitions resolve per service and a stale definition is rejected', async () => {
  const form = await api('/services/home-clean/form');
  assert.equal(form.status, 200, JSON.stringify(form.body));
  assert.equal(form.body.definition.schema.id, 'cleaning');
  assert.ok(form.body.definition.id);

  const stale = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    body: {
      serviceSlug: 'home-clean',
      addressId: SEED_ADDRESS,
      scheduledStart: bookableStart(),
      clientTotal: 0,
      scope: { answers: { size: 'medium' } },
      form: { definitionId: '00000000-0000-4000-8000-000000000000', version: 1 },
    },
  });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.error.code, 'form_version_stale');
});

// An admin upload stores a `service-icons` object path in `services.image_path`.
// The catalogue must hand the app a loadable public URL, not that bare path.
test('an uploaded service image is served as a public URL', async () => {
  const stamp = Date.now();
  const slug = `contract-image-${stamp}`;
  const objectPath = `service/${slug}-${stamp}.png`;
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
    'base64',
  );
  const upload = await fetch(`${SUPABASE_URL}/storage/v1/object/service-icons/${objectPath}`, {
    method: 'POST',
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      'Content-Type': 'image/png',
    },
    body: png,
  });
  assert.ok([200, 201].includes(upload.status), `image upload failed: ${upload.status}`);

  const category = await rest('/categories?select=id&slug=eq.cleaning');
  const created = await rest('/services', {
    method: 'POST',
    prefer: 'return=representation',
    body: {
      slug,
      name: 'Contract image probe',
      category_id: category.body[0].id,
      pricing_type: 'quote',
      duration_minutes: 60,
      image_path: objectPath,
      active: true,
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const serviceId = created.body[0].id;

  try {
    const expected = `${SUPABASE_URL}/storage/v1/object/public/service-icons/${objectPath}`;
    const catalogue = await api('/services');
    const row = catalogue.body.services.find((service) => service.slug === slug);
    assert.equal(row?.cardImage, expected);
    assert.equal(row?.imagePath, objectPath, 'the admin still needs the stored object path');

    const detail = await api(`/services/${slug}`);
    assert.equal(detail.status, 200, JSON.stringify(detail.body));
    assert.equal(detail.body.service?.cardImage, expected);
    assert.equal(detail.body.content?.cardImage, expected);
    assert.equal(detail.body.content?.heroImage, expected);

    const served = await fetch(expected);
    assert.equal(served.status, 200, 'the public URL must actually load');
    assert.match(served.headers.get('content-type') ?? '', /image\/png/);
  } finally {
    await rest(`/services?id=eq.${serviceId}`, { method: 'DELETE' });
    await fetch(`${SUPABASE_URL}/storage/v1/object/service-icons/${objectPath}`, {
      method: 'DELETE',
      headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
    });
  }
});

test('POST /bookings issues one signed target per attachment', async () => {
  const form = await api(`/services/${FIXED_SERVICE}/form`);
  const created = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    key: `contract-${Date.now()}`,
    body: {
      serviceSlug: FIXED_SERVICE,
      addressId: SEED_ADDRESS,
      scheduledStart: bookableStart(),
      clientTotal: 0,
      scope: { answers: { size: 'medium' } },
      form: { definitionId: form.body.definition.id, version: form.body.definition.version },
      media: [
        { clientId: 'photo-1', kind: 'image', mimeType: 'image/jpeg', bytes: 1024 },
        { clientId: 'video-1', kind: 'video', mimeType: 'video/mp4', bytes: 2048, durationMs: 5_000 },
      ],
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.uploads.length, 2);
  assert.deepEqual(
    created.body.uploads.map((upload) => upload.clientId).sort(),
    ['photo-1', 'video-1'],
  );
  for (const upload of created.body.uploads) {
    assert.ok(upload.mediaId);
    assert.ok(upload.uploadUrl.startsWith('http'));
    assert.ok(upload.expiresAtISO);
  }
  // `bookingId` is the GBX reference the app shows; REST filters and the media
  // routes below key on the row's UUID.
  state.bookingId = created.body.booking.id;
  assert.match(created.body.bookingId, /^GBX-[A-Z0-9]{10}$/);
  assert.equal(created.body.booking.reference, created.body.bookingId);

  const snapshots = await rest(
    `/booking_form_snapshots?select=form_definition_id,form_version&booking_id=eq.${state.bookingId}`,
  );
  assert.equal(snapshots.body.length, 1);
  assert.equal(snapshots.body[0].form_definition_id, form.body.definition.id);
  assert.equal(snapshots.body[0].form_version, form.body.definition.version);
});

test('signed upload completes, refresh refuses a finished file, delete removes it', async () => {
  const media = await rest(`/booking_media?select=id,storage_path,status&booking_id=eq.${state.bookingId}`);
  assert.equal(media.body.length, 2);
  state.mediaIds = media.body.map((row) => row.storage_path);

  const targets = await api(`/bookings/${state.bookingId}/media/targets`, {
    token: state.customerToken,
    method: 'POST',
    body: { items: [{ clientId: 'photo-2', kind: 'image', mimeType: 'image/png', bytes: 512 }] },
  });
  assert.equal(targets.status, 201, JSON.stringify(targets.body));
  const target = targets.body.uploads[0];
  state.mediaIds.push((await rest(`/booking_media?select=storage_path&id=eq.${target.mediaId}`)).body[0].storage_path);

  // The signed URL is the credential: no bearer token is attached here.
  const put = await fetch(target.uploadUrl, {
    method: 'PUT',
    headers: { ...target.headers, 'content-type': 'image/png' },
    body: Buffer.from('gabfix-contract-test'),
  });
  assert.ok(put.status >= 200 && put.status < 300, `PUT returned ${put.status}`);

  const complete = await api(`/bookings/${state.bookingId}/media/${target.mediaId}/complete`, {
    token: state.customerToken,
    method: 'POST',
  });
  assert.equal(complete.status, 200, JSON.stringify(complete.body));
  assert.equal(complete.body.media.status, 'uploaded');

  const refresh = await api(`/bookings/${state.bookingId}/media/${target.mediaId}/refresh`, {
    token: state.customerToken,
    method: 'POST',
  });
  assert.equal(refresh.status, 409);
  assert.equal(refresh.body.error.code, 'already_uploaded');

  const removed = await api(`/bookings/${state.bookingId}/media/${target.mediaId}`, {
    token: state.customerToken,
    method: 'DELETE',
  });
  assert.equal(removed.status, 200);
  const gone = await rest(`/booking_media?select=id&id=eq.${target.mediaId}`);
  assert.deepEqual(gone.body, []);
});

test('RLS: another customer cannot see the booking or its media', async () => {
  const asOwner = await rest(`/booking_media?select=id&booking_id=eq.${state.bookingId}`, {
    token: state.customerToken,
  });
  assert.equal(asOwner.body.length, 2);

  const asOther = await rest(`/booking_media?select=id&booking_id=eq.${state.bookingId}`, {
    token: state.otherToken,
  });
  assert.deepEqual(asOther.body, []);

  assert.equal((await api(`/bookings/${state.bookingId}`, { token: state.otherToken })).status, 404);
  assert.equal((await api(`/bookings/${state.bookingId}`, { token: state.deskToken })).status, 200);
});

test('RLS: receipts are desk-issued for the booking customer only', async () => {
  const receiptNumber = `CONTRACT-${Date.now()}`;
  const desk = await rest('/receipts', {
    token: state.deskToken,
    method: 'POST',
    prefer: 'return=representation',
    body: {
      booking_id: state.bookingId,
      number: receiptNumber,
      amount: 1000,
      issued_to: state.customerProfileId,
    },
  });
  assert.equal(desk.status, 201, JSON.stringify(desk.body));
  state.receiptIds.push(desk.body[0].id);

  const customer = await rest('/receipts', {
    token: state.customerToken,
    method: 'POST',
    prefer: 'return=representation',
    body: { booking_id: state.bookingId, number: `${receiptNumber}-C`, amount: 1000 },
  });
  assert.equal(customer.status, 403);

  const wrongTarget = await rest('/receipts', {
    token: state.deskToken,
    method: 'POST',
    prefer: 'return=representation',
    body: { booking_id: state.bookingId, number: `${receiptNumber}-W`, amount: 1000, issued_to: state.otherUserId },
  });
  assert.equal(wrongTarget.status, 403);

  const visible = await rest(`/receipts?select=id&booking_id=eq.${state.bookingId}`, {
    token: state.customerToken,
  });
  assert.deepEqual(visible.body.map((row) => row.id), state.receiptIds);
});

test('support: one conversation per customer and messages stay scoped', async () => {
  assert.equal((await api('/support/conversation')).status, 401);

  const first = await api('/support/conversation', { token: state.customerToken });
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(first.body.conversation.customer_id, state.customerProfileId);

  const again = await api('/support/conversation', { token: state.customerToken });
  assert.equal(again.body.conversation.id, first.body.conversation.id, 'D13: one row per customer');
  state.supportConversationIds.push(first.body.conversation.id);

  const empty = await api('/support/messages', {
    token: state.customerToken,
    method: 'POST',
    body: { body: '   ' },
  });
  assert.equal(empty.status, 400);
  assert.equal(empty.body.error.code, 'message_required');

  const sent = await api('/support/messages', {
    token: state.customerToken,
    method: 'POST',
    body: { body: 'The gate code is 1234.', bookingId: state.bookingId },
  });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  assert.equal(sent.body.message.sender_id, state.customerProfileId);
  state.supportMessageIds.push(sent.body.message.id);

  const thread = await api('/support/conversation', { token: state.customerToken });
  assert.ok(thread.body.messages.some((message) => message.id === sent.body.message.id));

  const other = await api('/support/conversation', { token: state.otherToken });
  assert.equal(other.status, 200);
  assert.notEqual(other.body.conversation.id, first.body.conversation.id);
  state.supportConversationIds.push(other.body.conversation.id);

  const peek = await rest(
    `/support_messages?select=id&conversation_id=eq.${first.body.conversation.id}`,
    { token: state.otherToken },
  );
  assert.deepEqual(peek.body, [], 'another customer must not read the thread');
});

test('quotes: only the booking customer and the desk can read a quote', async () => {
  assert.equal((await api('/quotes')).status, 401);

  const created = await rest('/quotes', {
    method: 'POST',
    prefer: 'return=representation',
    body: {
      booking_id: state.bookingId,
      requested_by: state.customerProfileId,
      description: 'Carpet deep clean',
      quoted_amount: 85_000,
      status: 'quoted',
      quoted_at: new Date().toISOString(),
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const quoteId = created.body[0].id;

  const customer = await api('/quotes', { token: state.customerToken });
  assert.equal(customer.status, 200, JSON.stringify(customer.body));
  assert.ok(customer.body.quotes.some((quote) => quote.id === quoteId));

  const desk = await api('/quotes', { token: state.deskToken });
  assert.ok(desk.body.quotes.some((quote) => quote.id === quoteId));

  const other = await api('/quotes', { token: state.otherToken });
  assert.ok(!other.body.quotes.some((quote) => quote.id === quoteId));
});

test('notifications: read and mark-read are scoped to the owner', async () => {
  assert.equal((await api('/notifications')).status, 401);

  const inserted = await rest('/notifications', {
    method: 'POST',
    prefer: 'return=representation',
    body: {
      user_id: state.customerProfileId,
      title: 'Contract notice',
      body: 'Your booking was confirmed.',
      type: 'booking',
    },
  });
  assert.ok(inserted.status === 201 || inserted.status === 200, JSON.stringify(inserted.body));
  const notificationId = inserted.body?.[0]?.id ?? inserted.body?.id;
  state.notificationIds.push(notificationId);

  const mine = await api('/notifications', { token: state.customerToken });
  assert.equal(mine.status, 200, JSON.stringify(mine.body));
  assert.ok(
    (mine.body.notifications ?? []).some((row) => row.id === notificationId),
    JSON.stringify(mine.body),
  );

  const theirs = await api('/notifications', { token: state.otherToken });
  assert.ok(
    !(theirs.body.notifications ?? []).some((row) => row.id === notificationId),
    JSON.stringify(theirs.body),
  );

  // RLS filters the row out, so another customer's mark-read is rejected.
  const attempted = await api(`/notifications/${notificationId}/read`, {
    token: state.otherToken,
    method: 'PATCH',
  });
  assert.equal(attempted.status, 404);
  const untouched = await rest(`/notifications?select=read_at&id=eq.${notificationId}`);
  assert.equal(untouched.body[0].read_at, null);

  const marked = await api(`/notifications/${notificationId}/read`, {
    token: state.customerToken,
    method: 'PATCH',
  });
  assert.equal(marked.status, 200);
  const read = await rest(`/notifications?select=read_at&id=eq.${notificationId}`);
  assert.ok(read.body[0].read_at, 'the owner marks the notification read');

  // Mark-read is idempotent: the same call again is still accepted.
  const again = await api(`/notifications/${notificationId}/read`, {
    token: state.customerToken,
    method: 'PATCH',
  });
  assert.equal(again.status, 200);
});

test('sessions: devices are scoped and a signed-out device is refused', async () => {
  const deviceA = `probe-a-${Date.now()}`;
  const deviceB = `probe-b-${Date.now()}`;
  state.sessionDevices.push(deviceA, deviceB);

  assert.equal((await api('/sessions')).status, 401);
  assert.equal(
    (
      await api('/sessions', {
        token: state.customerToken,
        method: 'POST',
        deviceId: deviceA,
        body: { platform: 'ios' },
      })
    ).status,
    400,
  );

  // A real sign-in through the auth route leaves an activity row for that device.
  const login = await api('/auth/login', {
    method: 'POST',
    body: { identifier: 'customer@gabfix.ug', password: PASSWORD },
    deviceId: deviceA,
    platform: 'ios',
  });
  assert.equal(login.status, 200, JSON.stringify(login.body));

  const first = await api('/sessions', {
    token: state.customerToken,
    method: 'POST',
    deviceId: deviceA,
    body: {
      deviceId: deviceA,
      name: 'Probe iPhone',
      platform: 'ios',
      osVersion: '17.4',
      appVersion: '1.0.0',
    },
  });
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.equal(first.body.session.name, 'Probe iPhone');
  assert.equal(first.body.session.platform, 'ios');

  // Registering the same device again updates that row instead of adding one.
  const repeat = await api('/sessions', {
    token: state.customerToken,
    method: 'POST',
    deviceId: deviceA,
    body: { deviceId: deviceA, name: 'Probe iPhone (renamed)', platform: 'ios' },
  });
  assert.equal(repeat.status, 201, JSON.stringify(repeat.body));
  assert.equal(repeat.body.session.id, first.body.session.id);
  assert.equal(repeat.body.session.name, 'Probe iPhone (renamed)');

  const second = await api('/sessions', {
    token: state.customerToken,
    method: 'POST',
    deviceId: deviceB,
    body: { deviceId: deviceB, name: 'Probe Android', platform: 'android' },
  });
  assert.equal(second.status, 201, JSON.stringify(second.body));

  const listed = await api('/sessions', { token: state.customerToken, deviceId: deviceA });
  assert.equal(listed.status, 200, JSON.stringify(listed.body));
  const ids = new Set(listed.body.sessions.map((row) => row.deviceId));
  assert.ok(ids.has(deviceA) && ids.has(deviceB), JSON.stringify(listed.body));

  const theirs = await api('/sessions', { token: state.otherToken });
  assert.ok(!theirs.body.sessions.some((row) => row.deviceId === deviceA || row.deviceId === deviceB));

  // Activity: the sign-in row is there, and the app cannot invent one.
  const activity = await api('/login-activity', { token: state.customerToken, deviceId: deviceA });
  assert.equal(activity.status, 200, JSON.stringify(activity.body));
  assert.ok(
    activity.body.events.some((event) => event.type === 'sign-in' && event.deviceId === deviceA),
    JSON.stringify(activity.body),
  );

  const invented = await api('/login-activity', {
    token: state.customerToken,
    method: 'POST',
    body: { kind: 'sign-in' },
  });
  assert.equal(invented.status, 400);

  const reported = await api('/login-activity', {
    token: state.customerToken,
    method: 'POST',
    deviceId: deviceA,
    body: { kind: 'password-changed', method: 'password' },
  });
  assert.equal(reported.status, 201, JSON.stringify(reported.body));
  const afterReport = await api('/login-activity', { token: state.customerToken, deviceId: deviceA });
  assert.ok(
    afterReport.body.events.some((event) => event.type === 'password-changed' && event.deviceId === deviceA),
    JSON.stringify(afterReport.body),
  );

  // Another customer cannot sign this device out; RLS hides the row, so it is a 404.
  const foreign = await api(`/sessions/${second.body.session.id}`, {
    token: state.otherToken,
    method: 'DELETE',
  });
  assert.equal(foreign.status, 404);

  // "Sign out other devices" keeps the caller and revokes the rest.
  const others = await api('/sessions/sign-out-others', {
    token: state.customerToken,
    method: 'POST',
    deviceId: deviceA,
    body: { deviceId: deviceA },
  });
  assert.equal(others.status, 200, JSON.stringify(others.body));
  assert.equal(others.body.signedOut, 1);

  const refused = await api('/sessions', { token: state.customerToken, deviceId: deviceB });
  assert.equal(refused.status, 401, JSON.stringify(refused.body));
  assert.equal(refused.body.error.code, 'session_revoked');
  // The device that kept its place is unaffected.
  assert.equal((await api('/sessions', { token: state.customerToken, deviceId: deviceA })).status, 200);

  // Signing in again on the revoked device revives its row.
  const revived = await api('/sessions', {
    token: state.customerToken,
    method: 'POST',
    deviceId: deviceB,
    body: { deviceId: deviceB, name: 'Probe Android', platform: 'android' },
  });
  assert.equal(revived.status, 201, JSON.stringify(revived.body));
  assert.equal((await api('/sessions', { token: state.customerToken, deviceId: deviceB })).status, 200);
});

test('wallet: saved numbers are scoped to the owner', async () => {
  const phone = `077${String(Date.now()).slice(-7)}`;

  assert.equal((await api('/wallet/numbers')).status, 401);

  const added = await api('/wallet/numbers', {
    token: state.customerToken,
    method: 'POST',
    body: { network: 'MTN', phone, label: 'Test number' },
  });
  assert.equal(added.status, 201, JSON.stringify(added.body));
  assert.equal(added.body.number.network, 'MTN');
  assert.equal(added.body.number.phone, phone);
  state.walletNumberId = added.body.number.id;

  // Duplicate is rejected.
  const dup = await api('/wallet/numbers', {
    token: state.customerToken,
    method: 'POST',
    body: { network: 'MTN', phone },
  });
  assert.equal(dup.status, 409, JSON.stringify(dup.body));

  // Owner sees it.
  const listed = await api('/wallet/numbers', { token: state.customerToken });
  assert.equal(listed.status, 200, JSON.stringify(listed.body));
  assert.ok(listed.body.numbers.some((row) => row.id === state.walletNumberId));

  // Another customer cannot see or delete it.
  const theirs = await api('/wallet/numbers', { token: state.otherToken });
  assert.equal(theirs.status, 200, JSON.stringify(theirs.body));
  assert.ok(!theirs.body.numbers.some((row) => row.id === state.walletNumberId));

  const foreign = await api(`/wallet/numbers/${state.walletNumberId}`, {
    token: state.otherToken,
    method: 'DELETE',
  });
  assert.equal(foreign.status, 404, JSON.stringify(foreign.body));

  // Owner can delete it.
  const removed = await api(`/wallet/numbers/${state.walletNumberId}`, {
    token: state.customerToken,
    method: 'DELETE',
  });
  assert.equal(removed.status, 200, JSON.stringify(removed.body));
});

test('audit: only an owner can read the change log', async () => {
  const owner = (await signIn('admin@gabfix.ug')).token;
  const manager = (await signIn('manager@gabfix.ug')).token;

  const page = await rest('/rpc/audit_log_page', {
    token: owner,
    method: 'POST',
    body: { p_limit: 5 },
  });
  assert.equal(page.status, 200, JSON.stringify(page.body));
  assert.ok(Array.isArray(page.body) && page.body.length > 0, 'the seeded log has entries');
  assert.ok('actor_name' in page.body[0], 'the actor name is joined for the console');
  assert.ok(Number(page.body[0].total) >= page.body.length);

  const tables = await rest('/rpc/audit_log_tables', { token: owner, method: 'POST', body: {} });
  assert.equal(tables.status, 200);
  assert.ok(tables.body.some((row) => row.table_name === 'bookings'));
  assert.ok(tables.body.every((row) => Number(row.events) > 0));

  const filtered = await rest('/rpc/audit_log_page', {
    token: owner,
    method: 'POST',
    body: { p_table: 'payments', p_action: 'INSERT', p_limit: 3 },
  });
  assert.equal(filtered.status, 200);
  for (const row of filtered.body) {
    assert.equal(row.table_name, 'payments');
    assert.equal(row.action, 'INSERT');
  }

  for (const token of [manager, state.customerToken]) {
    const refused = await rest('/rpc/audit_log_page', {
      token,
      method: 'POST',
      body: { p_limit: 1 },
    });
    assert.equal(refused.status, 403, 'the log stays owner-only');
    assert.match(JSON.stringify(refused.body), /owner can read the audit log/);
    assert.equal((await rest('/rpc/audit_log_summary', { token, method: 'POST', body: {} })).status, 403);
  }

  const summary = await rest('/rpc/audit_log_summary', {
    token: owner,
    method: 'POST',
    body: {},
  });
  assert.equal(summary.status, 200);
  // The log also records staff actions (sign-in, code issued, code revoked), which
  // are neither created/updated/deleted rows, so the three counts are a subset of
  // the whole log rather than a partition of it.
  assert.equal(Number(summary.body.events), Number(page.body[0].total));
  assert.ok(
    Number(summary.body.created) + Number(summary.body.updated) + Number(summary.body.deleted) <=
      Number(summary.body.events),
  );
  assert.ok(
    Number(summary.body.created) + Number(summary.body.updated) + Number(summary.body.deleted) > 0,
  );
});

test('deletion: blocked by an active booking, confirmed by password, financial rows kept', async () => {
  const phone = `07${String(Date.now()).slice(-8)}`;
  state.otpPhones.push(phone);

  const password = 'delete-contract-1';
  assert.equal(
    (await api('/auth/register', {
      method: 'POST',
      body: { name: 'Delete Contract', phone, password },
    })).status,
    201,
  );
  // Sign in with the password, then verify the number with that session.
  const login = await api('/auth/login', {
    method: 'POST',
    body: { identifier: phone, password },
  });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  const token = login.body.accessToken;
  const profileId = login.body.user.id;
  const code = (await api('/me/phone/request', { token, method: 'POST', body: { phone } })).body
    .debugCode;
  const verified = await api('/me/phone/verify', {
    token,
    method: 'POST',
    body: { phone, code },
  });
  assert.equal(verified.status, 200, JSON.stringify(verified.body));

  const clean = await api('/account/deletion', { token });
  assert.equal(clean.status, 200, JSON.stringify(clean.body));
  assert.equal(clean.body.status.canDelete, true);

  assert.equal((await api('/account/delete', { token, method: 'POST', body: {} })).status, 400);
  const wrong = await api('/account/delete', {
    token,
    method: 'POST',
    body: { password: 'not-the-password' },
  });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.body.error.code, 'password_mismatch');

  const start = new Date(Date.now() + 86_400_000);
  const inserted = await rest('/bookings', {
    method: 'POST',
    prefer: 'return=representation',
    body: {
      customer_id: profileId,
      status: 'confirmed',
      scheduled_start: start.toISOString(),
      scheduled_end: new Date(start.getTime() + 3_600_000).toISOString(),
      total_price: 100_000,
      customer_name: 'Delete Contract',
      customer_phone: phone,
    },
  });
  assert.equal(inserted.status, 201, JSON.stringify(inserted.body));
  const bookingId = inserted.body[0].id;

  const blocked = await api('/account/deletion', { token });
  assert.equal(blocked.body.status.canDelete, false);
  assert.equal(blocked.body.status.upcomingBookings, 1);
  assert.ok(blocked.body.status.outstandingBalance > 0);
  assert.equal(
    (await api('/account/delete', { token, method: 'POST', body: { password } })).status,
    409,
  );

  // Clearing the blocker lets the same request through.
  await rest(`/bookings?id=eq.${bookingId}`, { method: 'PATCH', body: { status: 'cancelled' } });
  const deleted = await api('/account/delete', { token, method: 'POST', body: { password } });
  assert.equal(deleted.status, 200, JSON.stringify(deleted.body));
  assert.equal(deleted.body.deleted, true);
  assert.equal(deleted.body.bookingsKept, 1, 'the cancelled booking row is kept');

  // The sign-in is gone, the profile is blanked and the financial row survives.
  assert.equal(
    (await api('/auth/login', { method: 'POST', body: { identifier: phone, password } })).status,
    401,
  );
  const profile = await rest(`/profiles?select=full_name,phone,auth_user_id,status&id=eq.${profileId}`);
  assert.equal(profile.body[0].full_name, 'Deleted customer');
  assert.equal(profile.body[0].phone, null);
  assert.equal(profile.body[0].auth_user_id, null);
  assert.equal(profile.body[0].status, 'deactivated');

  const booking = await rest(`/bookings?select=customer_name,customer_phone&id=eq.${bookingId}`);
  assert.equal(booking.body[0].customer_name, 'Deleted customer');
  assert.equal(booking.body[0].customer_phone, null);

  const record = await rest(`/account_deletions?select=phone_code,bookings_kept&profile_id=eq.${profileId}`);
  assert.equal(record.body.length, 1);
  assert.match(record.body[0].phone_code, /^[0-9a-f]{64}$/);
  assert.equal(record.body[0].bookings_kept, 1);

  // Fixtures: the log itself is append-only, so only the probe rows go.
  await rest(`/bookings?id=eq.${bookingId}`, { method: 'DELETE' });
  await rest(`/account_deletions?profile_id=eq.${profileId}`, { method: 'DELETE' });
  assert.equal((await rest(`/profiles?id=eq.${profileId}`, { method: 'DELETE' })).status, 204);
});

/** Desk settings and rate card are direct Postgres rows, not Hono routes, so the
 * contract is their RLS and role-gated writes through REST.
 */
test('desk settings: desk reads, only the owner writes, customer cannot see them', async () => {
  const owner = (await signIn('admin@gabfix.ug')).token;

  // A desk account sees the seeded row.
  const desk = await rest('/operations_settings', { token: state.deskToken });
  assert.equal(desk.status, 200, JSON.stringify(desk.body));
  assert.equal(desk.body.length, 1, 'there is exactly one settings row');
  assert.equal(desk.body[0].support_phone, '+256 793 195 401');
  assert.equal(desk.body[0].support_whatsapp, '+256 752 777 773');
  assert.equal(desk.body[0].support_email, 'gabfixuganda@gmail.com');
  assert.equal(desk.body[0].support_hours, 'Open 7 days \u00b7 7:00 am \u2013 9:00 pm');
  assert.equal(desk.body[0].cash_reminder_hours, 24);
  assert.equal(desk.body[0].auto_assign, true);
  assert.equal(desk.body[0].notify_unassigned, true);
  assert.equal(desk.body[0].notify_failed_payment, true);
  assert.ok(desk.body[0].updated_at, 'a seeded row still records when it was written');
  // A fresh db reset leaves updated_by null; after this suite has written (and
  // restored) the singleton it holds the writer's profile id. Either way the
  // column is exposed so the console can show who last changed the settings.
  assert.ok(
    desk.body[0].updated_by === null || typeof desk.body[0].updated_by === 'string',
    'the settings row reports who last wrote it',
  );

  // A second read by any desk account returns the same singleton.
  const deskAgain = await rest('/operations_settings', { token: state.deskToken });
  assert.equal(deskAgain.status, 200);
  assert.equal(deskAgain.body[0].id, desk.body[0].id);

  // A customer is not a desk account, so the row is RLS-filtered (200 with
  // zero rows, not 400 — Supabase returns an empty body when RLS blocks every
  // row rather than raising a status error).
  assert.equal(
    (await rest('/operations_settings', { token: state.customerToken })).status,
    200,
    'customer reads the table but RLS returns no rows',
  );
  assert.equal(
    (await rest('/operations_settings', { token: state.customerToken })).body.length,
    0,
    'customer sees zero settings rows',
  );
  assert.deepEqual(
    (await rest('/operations_settings?select=support_phone', { token: state.customerToken })).body,
    [],
    'a customer cannot read the settings by any filter',
  );

  // Only the owner can write settings; operations cannot. The PATCH must target
  // the singleton row with ?id=eq.true, otherwise Postgres 15+ rejects the
  // UPDATE for lacking a WHERE clause.
  const deskWrite = await rest(
    '/operations_settings?id=eq.true',
    {
      method: 'PATCH',
      token: state.deskToken,
      prefer: 'return=representation',
      body: { support_phone: '+256 799 000 001' },
    },
  );
  assert.equal(deskWrite.status, 200, JSON.stringify(deskWrite.body));
  assert.equal(deskWrite.body.length, 0, 'desk write is RLS-blocked (zero rows affected)');

  const patched = await rest(
    '/operations_settings?id=eq.true',
    {
      method: 'PATCH',
      token: owner,
      prefer: 'return=representation',
      body: { support_phone: '+256 799 000 001' },
    },
  );
  assert.equal(patched.status, 200, JSON.stringify(patched.body));
  assert.equal(patched.body[0].support_phone, '+256 799 000 001');
  assert.ok(patched.body[0].updated_at, 'the row records when it was changed');
  assert.ok(patched.body[0].updated_by, 'the row records who changed it');

  // A second write by the same owner is allowed and updates the timestamp.
  const again = await rest(
    '/operations_settings?id=eq.true',
    {
      method: 'PATCH',
      token: owner,
      prefer: 'return=representation',
      body: { support_hours: 'Open 7 days \u00b7 8:00 am \u2013 10:00 pm' },
    },
  );
  assert.equal(again.status, 200);
  assert.equal(again.body[0].support_hours, 'Open 7 days \u00b7 8:00 am \u2013 10:00 pm');
  assert.ok(again.body[0].updated_at > patched.body[0].updated_at, 'the second write updates the timestamp');

  // Restore the seeded value so the next run starts from the same baseline.
  const restored = await rest(
    '/operations_settings?id=eq.true',
    {
      method: 'PATCH',
      token: owner,
      prefer: 'return=representation',
      body: { support_phone: '+256 793 195 401', support_hours: 'Open 7 days \u00b7 7:00 am \u2013 9:00 pm' },
    },
  );
  assert.equal(restored.status, 200, 'restore writes through');
  assert.equal(restored.body.length, 1, 'restore updates the singleton row');
  assert.equal(restored.body[0].support_phone, '+256 793 195 401', 'seeded phone is back');
  assert.equal(restored.body[0].support_hours, 'Open 7 days \u00b7 7:00 am \u2013 9:00 pm', 'seeded hours are back');

});

test('rate card: desk reads, owner and manager write, customer cannot see it', async () => {
  const owner = (await signIn('admin@gabfix.ug')).token;

  // A desk account reads the seeded row.
  const desk = await rest('/rate_card', { token: state.deskToken });
  assert.equal(desk.status, 200, JSON.stringify(desk.body));
  assert.equal(desk.body.length, 1);
  assert.ok(typeof desk.body[0].card === 'object', 'the card is a JSON document');
  assert.ok(Array.isArray(desk.body[0].card.tiers), 'the seeded card carries tiers');
  assert.ok(typeof desk.body[0].card.addons === 'object', 'the seeded card carries addons');

  // A customer cannot read it at all (200 with zero rows).
  assert.equal(
    (await rest('/rate_card', { token: state.customerToken })).status,
    200,
    'customer reads the table but RLS returns no rows',
  );
  assert.equal(
    (await rest('/rate_card', { token: state.customerToken })).body.length,
    0,
    'customer sees zero rate card rows',
  );

  // A manager is operations, so can write the card.
  const managerCard = await rest(
    '/rate_card?id=eq.true',
    {
      method: 'PATCH',
      token: state.managerToken,
      prefer: 'return=representation',
      body: {
        card: { tiers: [{ name: 'probe', price: 1 }], addons: {} },
      },
    },
  );
  assert.equal(managerCard.status, 200, JSON.stringify(managerCard.body));
  assert.equal(managerCard.body[0].card.tiers[0].name, 'probe');

  // A desk cannot write the card (RLS blocks, zero rows affected).
  const deskCard = await rest(
    '/rate_card?id=eq.true',
    {
      method: 'PATCH',
      token: state.deskToken,
      prefer: 'return=representation',
      body: { card: { tiers: [{ name: 'blocked', price: 1 }] } },
    },
  );
  assert.equal(deskCard.status, 200, JSON.stringify(deskCard.body));
  assert.equal(deskCard.body.length, 0, 'desk write is RLS-blocked (zero rows affected)');

  // An owner write also works and records the actor.
  const ownerCard = await rest(
    '/rate_card?id=eq.true',
    {
      method: 'PATCH',
      token: owner,
      prefer: 'return=representation',
      body: { card: { tiers: [{ name: 'owner-probe', price: 2 }], addons: {} } },
    },
  );
  assert.equal(ownerCard.status, 200);
  assert.equal(ownerCard.body[0].card.tiers[0].name, 'owner-probe');
  assert.ok(ownerCard.body[0].updated_by, 'the card records who last updated it');

  // The real card is restored after the probe so the console keeps shipping the
  // real shape on the next run.
  const restoredCard = await rest(
    '/rate_card?id=eq.true',
    {
      method: 'PATCH',
      token: owner,
      prefer: 'return=representation',
      body: { card: desk.body[0].card },
    },
  );
  assert.equal(restoredCard.status, 200, 'card restore writes through');
  assert.equal(restoredCard.body.length, 1, 'card restore updates the singleton row');
  assert.equal(restoredCard.body[0].card.tiers[0].name, desk.body[0].card.tiers[0].name, 'seeded tier is back');

});

test('technician actions: availability and verification are capability-gated RPCs', async () => {
  const owner = (await signIn('admin@gabfix.ug')).token;

  // Seeded technicians are already verified; the seed now also marks them
  // active so the roster starts with at least one assignable technician.
  const roster = await rest('/technician_profiles?select=user_id,display_name,active,verified_at', {
    token: state.deskToken,
  });
  assert.equal(roster.status, 200, JSON.stringify(roster.body));
  assert.ok(roster.body.length >= 2, 'the seed carries at least two technicians');
  const startActive = roster.body.find((t) => t.active);
  const startVerified = roster.body.find((t) => t.verified_at);
  assert.ok(startActive, 'at least one technician is on the active roster');
  assert.ok(startVerified, 'at least one technician is already verified');

  // A technician who is off the roster in this test should not exist yet; the target
  // must be a real seeded profile so the RPC can find it.
  const target = startActive.user_id;
  const targetVerified = startVerified.user_id;

  // Availability is an assign_jobs capability; the support desk does not have it.
  const deskOffDuty = await rest('/rpc/set_technician_active', {
    token: state.deskToken,
    method: 'POST',
    body: { p_technician: target, p_active: false },
  });
  assert.equal(deskOffDuty.status, 403, JSON.stringify(deskOffDuty.body));
  assert.match(JSON.stringify(deskOffDuty.body), /not allowed to change availability/);

  // A manager is operations and does have assign_jobs. The RPC returns void, so
  // Supabase REST answers 204 No Content.
  const managerOffDuty = await rest('/rpc/set_technician_active', {
    token: state.managerToken,
    method: 'POST',
    body: { p_technician: target, p_active: false },
  });
  assert.equal(managerOffDuty.status, 204, JSON.stringify(managerOffDuty.body));

  // The roster now reflects the change. The filter must use user_id (the PK),
  // not id (which does not exist on this table).
  const afterOff = await rest('/technician_profiles?select=active,user_id&user_id=eq.' + target, {
    token: state.deskToken,
  });
  assert.equal(afterOff.status, 200);
  assert.equal(afterOff.body[0].active, false, 'the technician is now off duty');

  // A manager cannot verify technicians; that capability belongs to manage_staff.
  const managerVerify = await rest('/rpc/verify_technician', {
    token: state.managerToken,
    method: 'POST',
    body: { p_technician: targetVerified },
  });
  assert.equal(managerVerify.status, 403, JSON.stringify(managerVerify.body));
  assert.match(JSON.stringify(managerVerify.body), /not allowed to verify technicians/);

  // The owner can verify, and the actor is stamped on the row.
  const verified = await rest('/rpc/verify_technician', {
    token: owner,
    method: 'POST',
    body: { p_technician: targetVerified },
  });
  assert.equal(verified.status, 204, JSON.stringify(verified.body));
  const stamped = await rest('/technician_profiles?select=verified_at,verified_by,user_id&user_id=eq.' + targetVerified, {
    token: state.deskToken,
  });
  assert.equal(stamped.status, 200);
  assert.ok(stamped.body[0].verified_at, 'the verification timestamp is set');
  assert.ok(stamped.body[0].verified_by, 'the actor is recorded');

  // An unknown technician id is rejected by the RPC itself.
  const unknown = await rest('/rpc/set_technician_active', {
    token: state.managerToken,
    method: 'POST',
    body: { p_technician: '00000000-0000-4000-8000-000000000000', p_active: true },
  });
  assert.equal(unknown.status, 500, JSON.stringify(unknown.body));
  assert.match(JSON.stringify(unknown.body), /technician .* not found/);

  // Restore the roster to its seeded state at the end of the case.
  await rest('/rpc/set_technician_active', {
    token: state.managerToken,
    method: 'POST',
    body: { p_technician: target, p_active: true },
  });
});

test('payments: intents settle once, retries reuse the attempt, webhooks are signed', async () => {
  const start = new Date(Date.now() + 3 * 86_400_000);
  const inserted = await rest('/bookings', {
    method: 'POST',
    prefer: 'return=representation',
    body: {
      customer_id: state.customerProfileId,
      status: 'confirmed',
      scheduled_start: start.toISOString(),
      scheduled_end: new Date(start.getTime() + 3_600_000).toISOString(),
      total_price: 100_000,
      customer_name: 'Contract Customer',
      customer_phone: '+256700000001',
    },
  });
  assert.equal(inserted.status, 201, JSON.stringify(inserted.body));
  const bookingId = inserted.body[0].id;
  state.paymentBookingId = bookingId;

  // Cash is recorded by the desk, not authorised through a gateway.
  const cash = await api(`/bookings/${bookingId}/payments/intents`, {
    token: state.customerToken,
    method: 'POST',
    body: { amount: 40_000, method: 'cash', kind: 'deposit' },
  });
  assert.equal(cash.status, 400);
  assert.equal(cash.body.error.code, 'invalid_method');

  // Another customer cannot open an intent on this booking.
  const intruder = await api(`/bookings/${bookingId}/payments/intents`, {
    token: state.otherToken,
    method: 'POST',
    body: { amount: 1_000, method: 'mtn_momo', kind: 'deposit' },
  });
  assert.equal(intruder.status, 404);

  const key = `pay-contract-${Date.now()}`;
  const first = await api(`/bookings/${bookingId}/payments/intents`, {
    token: state.customerToken,
    method: 'POST',
    key,
    body: { amount: 40_000, method: 'mtn_momo', kind: 'deposit' },
  });
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.equal(first.body.intent.status, 'paid', 'the fake gateway approves instantly');
  assert.equal(first.body.payment.amount, 40_000);
  assert.equal(first.body.paid, 40_000);
  assert.equal(first.body.balance, 60_000);

  // The same key returns the same attempt: one charge, not two.
  const retried = await api(`/bookings/${bookingId}/payments/intents`, {
    token: state.customerToken,
    method: 'POST',
    key,
    body: { amount: 40_000, method: 'mtn_momo', kind: 'deposit' },
  });
  assert.equal(retried.body.intent.id, first.body.intent.id);
  const ledger = await rest(`/payments?select=id,amount&booking_id=eq.${bookingId}`);
  assert.equal(ledger.body.length, 1, 'a retry must not add a payment row');


  const tooMuch = await api(`/bookings/${bookingId}/payments/intents`, {
    token: state.customerToken,
    method: 'POST',
    body: { amount: 70_000, method: 'visa_card', kind: 'balance' },
  });
  assert.equal(tooMuch.status, 400);
  assert.equal(tooMuch.body.error.code, 'amount_too_high');

  // The same key must answer with its attempt even after that attempt settled the
  // booking. The app sends this confirmation once the prompt approves; before the
  // fix it was refused with `already_paid`, so a recorded payment showed as a
  // failure. A booking of its own keeps the totals above untouched.
  const shortBooking = await rest('/bookings', {
    method: 'POST',
    prefer: 'return=representation',
    body: {
      customer_id: state.customerProfileId,
      status: 'confirmed',
      scheduled_start: start.toISOString(),
      scheduled_end: new Date(start.getTime() + 3_600_000).toISOString(),
      total_price: 10_000,
      customer_name: 'Settled Replay',
      customer_phone: '+256700000001',
    },
  });
  const shortId = shortBooking.body[0].id;
  state.shortBookingId = shortId;
  const settleRest = await api(`/bookings/${shortId}/payments/intents`, {
    token: state.customerToken,
    method: 'POST',
    key: 'pay-contract-final',
    body: { amount: 10_000, method: 'mtn_momo', kind: 'balance' },
  });
  assert.equal(settleRest.status, 201, JSON.stringify(settleRest.body));
  assert.equal(settleRest.body.balance, 0);
  const replaySettled = await api(`/bookings/${shortId}/payments/intents`, {
    token: state.customerToken,
    method: 'POST',
    key: 'pay-contract-final',
    body: { amount: 10_000, method: 'mtn_momo', kind: 'balance' },
  });
  assert.equal(replaySettled.status, 201, JSON.stringify(replaySettled.body));
  assert.equal(replaySettled.body.intent.id, settleRest.body.intent.id);
  assert.equal(replaySettled.body.payment.amount, 10_000);

  // A brand-new attempt on a settled booking is still refused.
  const extra = await api(`/bookings/${shortId}/payments/intents`, {
    token: state.customerToken,
    method: 'POST',
    body: { amount: 1_000, method: 'mtn_momo', kind: 'balance' },
  });
  assert.equal(extra.status, 409);
  assert.equal(extra.body.error.code, 'already_paid');

  // A pending attempt, exactly as a real provider leaves it, settled by its callback.
  const providerReference = `fake_contract_${Date.now()}`;
  const pending = await rest('/payment_intents', {
    method: 'POST',
    prefer: 'return=representation',
    body: {
      booking_id: bookingId,
      customer_id: state.customerProfileId,
      created_by: state.customerProfileId,
      amount: 20_000,
      method: 'airtel_money',
      kind: 'balance',
      provider: 'fake',
      provider_reference: providerReference,
    },
  });
  assert.equal(pending.status, 201, JSON.stringify(pending.body));
  const intentId = pending.body[0].id;

  // The fake provider's documented development signing key (see payment-gateway.ts).
  const secret = process.env.PAYMENT_WEBHOOK_SECRET ?? 'gabfix-fake-gateway-secret';
  const webhook = async (payload, signingSecret) => {
    const timestamp = String(Date.now());
    const signature = createHmac('sha256', signingSecret)
      .update(`${timestamp}.${payload}`)
      .digest('hex');
    const response = await fetch(`${API_URL}/payments/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-gabfix-signature': signature,
        'x-gabfix-timestamp': timestamp,
      },
      body: payload,
    });
    return { status: response.status, body: await json(response) };
  };

  const event = JSON.stringify({ providerReference, status: 'paid', amount: 20_000 });
  assert.equal((await webhook(event, 'not-the-secret')).status, 401);
  assert.equal((await webhook(event, secret)).status, 200);

  const paid = await webhook(
    JSON.stringify({ providerReference, status: 'paid', amount: 20_000 }),
    secret,
  );
  assert.equal(paid.body.replayed, true, 'a repeated callback is acknowledged once');
  const settled = await rest(`/payments?select=id,amount&booking_id=eq.${bookingId}`);
  assert.equal(settled.body.length, 2, 'the second settlement wrote one row');
  const intent = await rest(`/payment_intents?select=status,payment_id&id=eq.${intentId}`);
  assert.equal(intent.body[0].status, 'paid');
  assert.ok(intent.body[0].payment_id);

  // An amount the customer never agreed to is refused, and the attempt stays open.
  const secondReference = `fake_contract_late_${Date.now()}`;
  const second = await rest('/payment_intents', {
    method: 'POST',
    prefer: 'return=representation',
    body: {
      booking_id: bookingId,
      customer_id: state.customerProfileId,
      amount: 10_000,
      method: 'mtn_momo',
      kind: 'balance',
      provider: 'fake',
      provider_reference: secondReference,
    },
  });
  const secondId = second.body[0].id;
  const mismatch = await webhook(
    JSON.stringify({ providerReference: secondReference, status: 'paid', amount: 1_000 }),
    secret,
  );
  assert.equal(mismatch.status, 400);
  assert.equal(mismatch.body.error.code, 'amount_mismatch');

  const failed = await webhook(
    JSON.stringify({
      providerReference: secondReference,
      status: 'failed',
      amount: 10_000,
      reason: 'Insufficient funds',
    }),
    secret,
  );
  assert.equal(failed.status, 200);
  assert.equal(failed.body.status, 'failed');
  const failedIntent = await rest(
    `/payment_intents?select=status,failure_reason,payment_id&id=eq.${secondId}`,
  );
  assert.equal(failedIntent.body[0].status, 'failed');
  assert.equal(failedIntent.body[0].failure_reason, 'Insufficient funds');
  assert.equal(failedIntent.body[0].payment_id, null);
  assert.equal(
    (await rest(`/payments?select=id&booking_id=eq.${bookingId}`)).body.length,
    2,
    'a declined attempt writes no payment row',
  );

  // Attempts are scoped: another customer cannot read this one.
  assert.equal((await api(`/payments/intents/${intentId}`, { token: state.otherToken })).status, 404);
  const read = await api(`/payments/intents/${intentId}`, { token: state.customerToken });
  assert.equal(read.status, 200);
  assert.equal(read.body.intent.status, 'paid');
  assert.equal(read.body.paid, 60_000);
  assert.equal(read.body.balance, 40_000);
});

test('promos: dashboard codes are public and eligibility follows the service', async () => {
  // No promo codes are seeded: the desk creates every campaign, so the test makes
  // its own code and checks that a freshly created one reaches the dashboard.
  const code = `PUB${Date.now().toString(36).toUpperCase()}`;
  const created = await rest('/promo_codes', {
    method: 'POST',
    prefer: 'return=representation',
    body: {
      code,
      title: 'Contract dashboard offer',
      caption: 'Test only',
      kind: 'percent',
      value: 20,
      scope: 'services',
      service_slugs: ['home-clean'],
      max_redemptions: 10,
      per_customer_limit: 1,
      active: true,
      show_on_dashboard: true,
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  state.dashboardPromoId = created.body[0].id;

  const list = await api('/promos');
  assert.equal(list.status, 200);
  const welcome = (list.body.promos ?? []).find((promo) => promo.code === code);
  assert.ok(welcome, 'a desk-created code is on the dashboard');
  assert.equal(welcome.showOnDashboard, true);
  assert.equal(welcome.kind, 'percent');

  const eligible = await api(`/promos/${code}?subtotal=100000&serviceSlug=home-clean`);
  assert.equal(eligible.status, 200);
  assert.equal(eligible.body.valid, true);
  assert.equal(eligible.body.discount, 20_000);

  const wrongService = await api(`/promos/${code}?subtotal=100000&serviceSlug=deep-clean`);
  assert.equal(wrongService.status, 200);
  assert.equal(wrongService.body.valid, false);
  assert.equal(wrongService.body.reason, 'promo_wrong_service');

  const missing = await api('/promos/NO-SUCH-CODE');
  assert.equal(missing.status, 200);
  assert.equal(missing.body.valid, false);
  assert.equal(missing.body.reason, 'promo_invalid');
});

test('referrals: a code is issued and one friend can redeem it once', async () => {
  const own = await api('/referrals', { token: state.customerToken });
  assert.equal(own.status, 200);
  assert.match(own.body.code, /^[A-Z0-9]+$/);
  assert.ok(Array.isArray(own.body.referrals));
  assert.ok(Array.isArray(own.body.credits));

  const self = await api('/referrals/redeem', {
    token: state.customerToken,
    method: 'POST',
    body: { code: own.body.code },
  });
  assert.equal(self.status, 200);
  assert.equal(self.body.message, 'You cannot refer yourself.');

  const redeemed = await api('/referrals/redeem', {
    token: state.otherToken,
    method: 'POST',
    body: { code: own.body.code },
  });
  assert.equal(redeemed.status, 200);
  assert.equal(redeemed.body.found, true);
  assert.equal(redeemed.body.stage, 'joined');
  assert.ok(redeemed.body.referralId);
  state.referralIds.push(redeemed.body.referralId);

  const again = await api('/referrals/redeem', {
    token: state.otherToken,
    method: 'POST',
    body: { code: own.body.code },
  });
  assert.equal(again.status, 200);
  assert.equal(again.body.message, 'You already have a referral.');

  const refreshed = await api('/referrals', { token: state.customerToken });
  const row = (refreshed.body.referrals ?? []).find((item) => item.id === redeemed.body.referralId);
  assert.ok(row, 'the referrer sees the new friend');
  assert.equal(row.stage, 'joined');
  assert.ok(row.name);
  assert.ok(
    row.phoneMasked === '' || /^0\d{2}•••••\d{2}$/.test(row.phoneMasked),
    'the friend phone is masked',
  );
  assert.equal(refreshed.body.code, own.body.code);
});

test('a fixed-price booking redeems a desk-created promo once', async () => {
  const code = `CARPET${Date.now().toString(36).toUpperCase()}`;
  const created = await rest('/promo_codes', {
    method: 'POST',
    prefer: 'return=representation',
    body: {
      code,
      title: 'Contract carpet offer',
      caption: 'Test only',
      kind: 'percent',
      value: 10,
      scope: 'services',
      service_slugs: ['carpet-clean'],
      max_redemptions: 50,
      per_customer_limit: 1,
      active: true,
      show_on_dashboard: false,
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  state.promoId = created.body[0].id;

  const booking = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    key: `promo-${Date.now()}`,
    body: {
      serviceSlug: 'carpet-clean',
      addressId: SEED_ADDRESS,
      scheduledStart: bookableStart(),
      clientTotal: 85_000,
      promoCode: code,
    },
  });
  assert.equal(booking.status, 201, JSON.stringify(booking.body));
  state.promoBookingId = booking.body.booking.id;
  assert.equal(booking.body.promoApply.valid, true);
  assert.equal(booking.body.promoApply.discount, 8_500);
  assert.equal(booking.body.booking.total, 76_500);
  assert.equal(booking.body.priceBreakdown.promoDiscount, 8_500);

  const row = await rest(
    `/bookings?select=total_price,promo_code,promo_discount&id=eq.${state.promoBookingId}`,
  );
  assert.equal(Number(row.body[0].total_price), 76_500);
  assert.equal(row.body[0].promo_code, code);
  assert.equal(Number(row.body[0].promo_discount), 8_500);

  const redemption = await rest(`/promo_redemptions?select=amount_discounted&promo_id=eq.${state.promoId}`);
  assert.equal(redemption.body.length, 1);
  assert.equal(Number(redemption.body[0].amount_discounted), 8_500);
});

test('promo scope covers a category or a service list, and a used code leaves that customer list', async () => {
  const stamp = Date.now().toString(36).toUpperCase();
  const categoryCode = `SCOPECAT${stamp}`;
  const servicesCode = `SCOPELIST${stamp}`;

  const categoryCreated = await rest('/promo_codes', {
    method: 'POST',
    prefer: 'return=representation',
    body: {
      code: categoryCode,
      title: 'Category scope',
      kind: 'percent',
      value: 15,
      scope: 'category',
      service_category: 'upholstery',
      max_redemptions: 50,
      per_customer_limit: 1,
      active: true,
      show_on_dashboard: true,
    },
  });
  assert.equal(categoryCreated.status, 201, JSON.stringify(categoryCreated.body));
  state.scopePromoIds.push(categoryCreated.body[0].id);

  const servicesCreated = await rest('/promo_codes', {
    method: 'POST',
    prefer: 'return=representation',
    body: {
      code: servicesCode,
      title: 'Service list scope',
      kind: 'percent',
      value: 10,
      scope: 'services',
      service_slugs: ['carpet-clean', 'deep-clean'],
      max_redemptions: 50,
      per_customer_limit: 1,
      active: true,
      show_on_dashboard: true,
    },
  });
  assert.equal(servicesCreated.status, 201, JSON.stringify(servicesCreated.body));
  state.scopePromoIds.push(servicesCreated.body[0].id);

  // Category scope matches the service's catalogue category, not its slug.
  const categoryOk = await api(`/promos/${categoryCode}?subtotal=85000&serviceSlug=carpet-clean`);
  assert.equal(categoryOk.body.valid, true);
  assert.equal(categoryOk.body.discount, 12_750);
  const categoryWrong = await api(`/promos/${categoryCode}?subtotal=45000&serviceSlug=home-clean`);
  assert.equal(categoryWrong.body.valid, false);
  assert.equal(categoryWrong.body.reason, 'promo_wrong_service');

  // List scope accepts every ticked service and refuses the rest.
  for (const slug of ['carpet-clean', 'deep-clean']) {
    const row = await api(`/promos/${servicesCode}?subtotal=45000&serviceSlug=${slug}`);
    assert.equal(row.body.valid, true, `${slug} is in the ticked list`);
  }
  const listWrong = await api(`/promos/${servicesCode}?subtotal=45000&serviceSlug=home-clean`);
  assert.equal(listWrong.body.valid, false);
  assert.equal(listWrong.body.reason, 'promo_wrong_service');

  const beforeUse = await api('/promos', { token: state.customerToken });
  assert.ok(
    (beforeUse.body.promos ?? []).some((promo) => promo.code === categoryCode),
    'an unused code is on the customer dashboard',
  );

  const booking = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    key: `scope-promo-${Date.now()}`,
    body: {
      serviceSlug: 'carpet-clean',
      addressId: SEED_ADDRESS,
      scheduledStart: bookableStart(),
      clientTotal: 85_000,
      promoCode: categoryCode,
    },
  });
  assert.equal(booking.status, 201, JSON.stringify(booking.body));
  state.scopeBookingIds.push(booking.body.booking.id);
  assert.equal(booking.body.promoApply.valid, true);
  assert.equal(booking.body.promoApply.discount, 12_750);

  const afterUse = await api('/promos', { token: state.customerToken });
  assert.ok(
    !(afterUse.body.promos ?? []).some((promo) => promo.code === categoryCode),
    'a used-up code is hidden from that customer',
  );
  const anonymous = await api('/promos');
  assert.ok((anonymous.body.promos ?? []).some((promo) => promo.code === categoryCode));
  const otherCustomer = await api('/promos', { token: state.otherToken });
  assert.ok(
    (otherCustomer.body.promos ?? []).some((promo) => promo.code === categoryCode),
    'another customer still sees the code',
  );

  const usedAgain = await api(`/promos/${categoryCode}?subtotal=85000&serviceSlug=carpet-clean`, {
    token: state.customerToken,
  });
  assert.equal(usedAgain.body.valid, false);
  assert.equal(usedAgain.body.reason, 'promo_per_customer');
});

test('an hourly booking holds its promo until the quote is accepted', async () => {
  const code = `HELD${Date.now().toString(36).toUpperCase()}`;
  const promoCreated = await rest('/promo_codes', {
    method: 'POST',
    prefer: 'return=representation',
    body: {
      code,
      title: 'Contract held offer',
      caption: 'Test only',
      kind: 'percent',
      value: 20,
      scope: 'services',
      service_slugs: ['home-clean'],
      max_redemptions: 10,
      per_customer_limit: 1,
      active: true,
      show_on_dashboard: false,
    },
  });
  assert.equal(promoCreated.status, 201, JSON.stringify(promoCreated.body));
  state.quotePromoId = promoCreated.body[0].id;

  const form = await api('/services/home-clean/form');
  const created = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    key: `pending-promo-${Date.now()}`,
    body: {
      serviceSlug: 'home-clean',
      addressId: SEED_ADDRESS,
      scheduledStart: bookableStart(),
      clientTotal: 0,
      promoCode: code,
      scope: { answers: { size: 'medium' } },
      form: { definitionId: form.body.definition.id, version: form.body.definition.version },
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  state.quoteBookingId = created.body.booking.id;
  assert.equal(created.body.promoApply.valid, true);
  assert.equal(created.body.promoApply.reason, 'promo_pending_quote');
  assert.equal(created.body.promoApply.discount, 0);
  assert.equal(created.body.booking.total, 0);

  const held = await rest(
    `/bookings?select=promo_code,promo_discount,total_price&id=eq.${state.quoteBookingId}`,
  );
  assert.equal(held.body[0].promo_code, code);
  assert.equal(Number(held.body[0].total_price), 0);

  // The booking request trigger already opened the pending quote.
  const existing = await rest(
    `/quotes?select=id&booking_id=eq.${state.quoteBookingId}`,
  );
  assert.equal(existing.body.length, 1);
  state.quoteId = existing.body[0].id;
  const quote = await rest(`/quotes?id=eq.${state.quoteId}`, {
    method: 'PATCH',
    prefer: 'return=representation',
    body: {
      description: 'Two hours, one cleaner',
      quoted_amount: 100_000,
      status: 'quoted',
      quoted_at: new Date().toISOString(),
    },
  });
  assert.equal(quote.status, 200, JSON.stringify(quote.body));

  const accepted = await api(`/quotes/${state.quoteId}/respond`, {
    token: state.customerToken,
    method: 'POST',
    body: { action: 'accept' },
  });
  assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
  assert.equal(Number(accepted.body.booking.total_price), 80_000);

  const repriced = await rest(
    `/bookings?select=promo_code,promo_discount,total_price&id=eq.${state.quoteBookingId}`,
  );
  assert.equal(repriced.body[0].promo_code, code);
  assert.equal(Number(repriced.body[0].promo_discount), 20_000);
  assert.equal(Number(repriced.body[0].total_price), 80_000);

  const redemption = await rest(
    `/promo_redemptions?select=amount_discounted&booking_id=eq.${state.quoteBookingId}`,
  );
  assert.equal(redemption.body.length, 1);
  assert.equal(Number(redemption.body[0].amount_discounted), 20_000);
});

test('bookings ignore crew availability while dispatch keeps the 30-minute turnaround', async () => {
  const dateISO = bookableStart(8).slice(0, 10);
  const at = (hour, minute = 0) =>
    `${dateISO}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+03:00`;
  const daniel = await rest(
    '/technician_profiles?select=user_id,display_name&display_name=eq.Daniel%20Cleaner',
  );
  assert.equal(daniel.status, 200, JSON.stringify(daniel.body));
  const danielId = daniel.body[0]?.user_id;
  assert.ok(danielId, 'the seeded Daniel Cleaner profile exists');

  // carpet-clean needs cleaning skill: only Daniel has it in seed (Moses is electrical/plumbing).
  const before = await api(`/availability?service=carpet-clean&date=${dateISO}`);
  assert.equal(before.status, 200, JSON.stringify(before.body));
  const slot = (rows, time) => (rows ?? []).find((s) => s.time === time);
  assert.equal(slot(before.body.slots, '09:00')?.available, true, '09:00 should be free before setup');
  assert.equal(slot(before.body.slots, '11:00')?.available, true, '11:00 should be free before setup');

  // Create and assign Daniel to 09:15-10:45 (carpet-clean is 90 minutes).
  const created = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    key: `turnaround-base-${Date.now()}`,
    body: {
      serviceSlug: 'carpet-clean',
      addressId: SEED_ADDRESS,
      scheduledStart: at(9, 15),
      clientTotal: 85_000,
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const baseId = created.body.booking.id;
  const baseReference = created.body.booking.reference;
  state.turnaroundBookingIds.push(baseId);
  const assigned = await rest('/rpc/assign_technician', {
    token: state.managerToken,
    method: 'POST',
    body: { p_booking: baseId, p_technician: danielId, p_crew_role: 'lead' },
  });
  assert.equal(assigned.status, 200, JSON.stringify(assigned.body));

  // Crew rosters no longer restrict booking: 11:00 is only 15 minutes after
  // Daniel's 10:45 finish, yet the slot stays on offer and the booking is
  // accepted. The grid runs hourly through the whole day: 00:00 to 23:00.
  const after = await api(`/availability?service=carpet-clean&date=${dateISO}`);
  assert.equal(after.status, 200, JSON.stringify(after.body));
  assert.equal(after.body.slots.length, 24, '00:00 through 23:00 inclusive');
  assert.equal(slot(after.body.slots, '11:00')?.available, true, '11:00 stays bookable with Daniel busy');
  assert.equal(slot(after.body.slots, '00:00')?.available, true, 'the grid starts at 00:00');
  assert.equal(slot(after.body.slots, '23:00')?.available, true, 'the grid runs to 23:00');

  const overlapping = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    key: `overlap-${Date.now()}`,
    body: {
      serviceSlug: 'carpet-clean',
      addressId: SEED_ADDRESS,
      scheduledStart: at(11),
      clientTotal: 85_000,
    },
  });
  assert.equal(overlapping.status, 201, JSON.stringify(overlapping.body));
  const overlappingId = overlapping.body.booking.id;
  state.turnaroundBookingIds.push(overlappingId);

  // Dispatch still refuses to put Daniel on a job that starts inside the buffer.
  const overlapAssign = await rest('/rpc/assign_technician', {
    token: state.managerToken,
    method: 'POST',
    body: { p_booking: overlappingId, p_technician: danielId, p_crew_role: 'lead' },
  });
  assert.equal(overlapAssign.status, 400, JSON.stringify(overlapAssign.body));
  assert.match(JSON.stringify(overlapAssign.body), /30 minutes between jobs/);

  // 11:15 is exactly 30 minutes after the 10:45 finish: Daniel can take it.
  const ok = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    key: `turnaround-ok-${Date.now()}`,
    body: {
      serviceSlug: 'carpet-clean',
      addressId: SEED_ADDRESS,
      scheduledStart: at(11, 15),
      clientTotal: 85_000,
    },
  });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  const okId = ok.body.booking.id;
  state.turnaroundBookingIds.push(okId);
  const okAssign = await rest('/rpc/assign_technician', {
    token: state.managerToken,
    method: 'POST',
    body: { p_booking: okId, p_technician: danielId, p_crew_role: 'helper' },
  });
  assert.equal(okAssign.status, 200, JSON.stringify(okAssign.body));

  // Direct RPC guard: assigning Daniel to a booking that starts inside the buffer fails.
  const probe = await rest('/bookings', {
    method: 'POST',
    prefer: 'return=representation',
    body: {
      customer_id: state.customerProfileId,
      address_id: SEED_ADDRESS,
      source: 'staff',
      status: 'confirmed',
      technicians_needed: 1,
      scheduled_start: at(11),
      scheduled_end: at(12, 30),
      total_price: 85000,
    },
  });
  assert.equal(probe.status, 201, JSON.stringify(probe.body));
  const probeId = probe.body[0].id;
  state.turnaroundBookingIds.push(probeId);
  const probeAssign = await rest('/rpc/assign_technician', {
    token: state.managerToken,
    method: 'POST',
    body: { p_booking: probeId, p_technician: danielId, p_crew_role: 'helper' },
  });
  assert.equal(probeAssign.status, 400, JSON.stringify(probeAssign.body));
  assert.match(JSON.stringify(probeAssign.body), /30 minutes between jobs/);
  assert.match(JSON.stringify(probeAssign.body), new RegExp(baseReference));

  // Symmetric "before" rule: assigning a job that ends inside the buffer is refused.
  const beforeConflict = await rest('/bookings', {
    method: 'POST',
    prefer: 'return=representation',
    body: {
      customer_id: state.customerProfileId,
      address_id: SEED_ADDRESS,
      source: 'staff',
      status: 'confirmed',
      technicians_needed: 1,
      scheduled_start: at(8, 30),
      scheduled_end: at(9, 5),
      total_price: 85000,
    },
  });
  assert.equal(beforeConflict.status, 201, JSON.stringify(beforeConflict.body));
  const beforeConflictId = beforeConflict.body[0].id;
  state.turnaroundBookingIds.push(beforeConflictId);
  const beforeConflictAssign = await rest('/rpc/assign_technician', {
    token: state.managerToken,
    method: 'POST',
    body: { p_booking: beforeConflictId, p_technician: danielId, p_crew_role: 'helper' },
  });
  assert.equal(beforeConflictAssign.status, 400, JSON.stringify(beforeConflictAssign.body));
  assert.match(JSON.stringify(beforeConflictAssign.body), /30 minutes between jobs/);

  // Do not let these fixtures leak into the tracking test, which assigns Daniel
  // on the same weekday and then needs him free.
  for (const id of state.turnaroundBookingIds) {
    await rest(`/bookings?id=eq.${id}`, { method: 'DELETE' });
  }
  state.turnaroundBookingIds.length = 0;
});

test('assign_booking_team assigns lead and helpers and enforces turnaround', async () => {
  const tech = await rest('/technician_profiles?select=user_id,display_name&order=display_name.asc', {
    token: state.managerToken,
  });
  assert.equal(tech.status, 200, JSON.stringify(tech.body));
  const danielId = tech.body.find((row) => row.display_name === 'Daniel Cleaner')?.user_id;
  const mosesId = tech.body.find((row) => row.display_name === 'Moses Electric')?.user_id;
  assert.ok(danielId && mosesId);

  // Team assignment now checks skills. Moses is electrical/plumbing, so this
  // test grants him the cleaning skill for its own bookings and removes it after.
  const cleaningSkillId = (await rest('/skills?select=id&name=eq.cleaning')).body[0]?.id;
  assert.ok(cleaningSkillId, 'the cleaning skill must exist');
  const granted = await rest('/technician_skills', {
    method: 'POST',
    prefer: 'return=representation',
    body: { technician_id: mosesId, skill_id: cleaningSkillId },
  });
  assert.equal(granted.status, 201, JSON.stringify(granted.body));

  const start = bookableStart(20);
  const at = (hours, minutes) => {
    const value = new Date(start);
    value.setUTCHours(hours, minutes, 0, 0);
    return value.toISOString();
  };

  const created = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    key: `team-assign-booking-${Date.now()}`,
    body: {
      serviceSlug: 'carpet-clean',
      addressId: SEED_ADDRESS,
      scheduledStart: at(9, 0),
      clientTotal: 85_000,
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const bookingId = created.body.booking.id;
  state.turnaroundBookingIds.push(bookingId);

  const assigned = await rest('/rpc/assign_booking_team', {
    token: state.managerToken,
    method: 'POST',
    body: {
      p_booking: bookingId,
      p_lead_technician: danielId,
      p_helper_technicians: [mosesId],
    },
  });
  assert.equal(assigned.status, 200, JSON.stringify(assigned.body));
  const rows = assigned.body;
  assert.equal(rows.length, 2);
  assert.ok(rows.some((row) => row.technician_id === danielId && row.crew_role === 'lead'));
  assert.ok(rows.some((row) => row.technician_id === mosesId && row.crew_role === 'helper'));

  // The customer's app reads the crew from GET /bookings, so every member must
  // survive that read under the customer's own RLS.
  const mine = await api('/bookings', { token: state.customerToken });
  assert.equal(mine.status, 200, JSON.stringify(mine.body));
  const listed = (mine.body.bookings ?? []).find((row) => row.id === bookingId);
  assert.ok(listed, 'the new booking is missing from the customer list');
  assert.equal(listed.assignments.length, 2, JSON.stringify(listed.assignments));
  assert.ok(listed.assignments.some((row) => row.technicianId === danielId && row.role === 'lead'));
  assert.ok(listed.assignments.some((row) => row.technicianId === mosesId && row.role === 'helper'));

  // A conflicting booking for the helper should be refused by the team RPC.
  const conflict = await rest('/bookings', {
    method: 'POST',
    prefer: 'return=representation',
    body: {
      customer_id: state.customerProfileId,
      address_id: SEED_ADDRESS,
      source: 'staff',
      status: 'confirmed',
      technicians_needed: 1,
      scheduled_start: at(10, 45),
      scheduled_end: at(12, 15),
      total_price: 85000,
    },
  });
  assert.equal(conflict.status, 201, JSON.stringify(conflict.body));
  const conflictId = conflict.body[0].id;
  state.turnaroundBookingIds.push(conflictId);
  const conflictAssign = await rest('/rpc/assign_booking_team', {
    token: state.managerToken,
    method: 'POST',
    body: {
      p_booking: conflictId,
      p_lead_technician: mosesId,
      p_helper_technicians: [],
    },
  });
  assert.equal(conflictAssign.status, 400, JSON.stringify(conflictAssign.body));
  assert.match(JSON.stringify(conflictAssign.body), /30 minutes between jobs/);

  // A two-technician job cannot be saved with a one-person crew.
  const twoUp = await rest('/bookings', {
    method: 'POST',
    prefer: 'return=representation',
    body: {
      customer_id: state.customerProfileId,
      address_id: SEED_ADDRESS,
      source: 'staff',
      status: 'confirmed',
      technicians_needed: 2,
      scheduled_start: at(16, 0),
      scheduled_end: at(17, 30),
      total_price: 120000,
    },
  });
  assert.equal(twoUp.status, 201, JSON.stringify(twoUp.body));
  const twoUpId = twoUp.body[0].id;
  state.turnaroundBookingIds.push(twoUpId);

  const tooFew = await rest('/rpc/assign_booking_team', {
    token: state.managerToken,
    method: 'POST',
    body: { p_booking: twoUpId, p_lead_technician: danielId, p_helper_technicians: [] },
  });
  assert.equal(tooFew.status, 400, JSON.stringify(tooFew.body));
  assert.match(JSON.stringify(tooFew.body), /needs 2 technicians/);

  const fullCrew = await rest('/rpc/assign_booking_team', {
    token: state.managerToken,
    method: 'POST',
    body: {
      p_booking: twoUpId,
      p_lead_technician: danielId,
      p_helper_technicians: [mosesId],
    },
  });
  assert.equal(fullCrew.status, 200, JSON.stringify(fullCrew.body));
  assert.equal(fullCrew.body.length, 2);

  await rest(`/technician_skills?technician_id=eq.${mosesId}&skill_id=eq.${cleaningSkillId}`, {
    method: 'DELETE',
  });
});

// The ERP's "Complete job" button: travel, start, then complete. A trigger on
// `bookings` runs on this status change, so this is the end-to-end path that
// breaks whenever a completion trigger is wrong.
test('a technician can start and complete an assigned job', async () => {
  const tech = await signIn('tech1@gabfix.ug');
  const techRow = await rest('/technician_profiles?select=user_id&display_name=eq.Daniel%20Cleaner', {
    token: state.managerToken,
  });
  const danielId = techRow.body[0]?.user_id;
  assert.ok(danielId, 'Daniel is missing from the technician roster');

  const start = bookableStart(27);
  const at = (hours, minutes) => {
    const value = new Date(start);
    value.setUTCHours(hours, minutes, 0, 0);
    return value.toISOString();
  };

  const created = await rest('/bookings', {
    method: 'POST',
    prefer: 'return=representation',
    body: {
      customer_id: state.customerProfileId,
      address_id: SEED_ADDRESS,
      source: 'staff',
      status: 'confirmed',
      technicians_needed: 1,
      scheduled_start: at(13, 0),
      scheduled_end: at(14, 30),
      total_price: 85000,
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const bookingId = created.body[0].id;
  state.turnaroundBookingIds.push(bookingId);

  const assigned = await rest('/rpc/assign_booking_team', {
    token: state.managerToken,
    method: 'POST',
    body: { p_booking: bookingId, p_lead_technician: danielId, p_helper_technicians: [] },
  });
  assert.equal(assigned.status, 200, JSON.stringify(assigned.body));

  const onTheWay = await rest('/rpc/set_booking_on_the_way', {
    token: tech.token,
    method: 'POST',
    body: { p_booking: bookingId },
  });
  assert.ok([200, 204].includes(onTheWay.status), JSON.stringify(onTheWay.body));

  const started = await rest('/rpc/start_job', {
    token: tech.token,
    method: 'POST',
    body: { p_booking: bookingId },
  });
  assert.ok([200, 204].includes(started.status), JSON.stringify(started.body));

  const completed = await rest('/rpc/complete_job', {
    token: tech.token,
    method: 'POST',
    body: { p_booking: bookingId, p_billed_hours: 2 },
  });
  assert.ok([200, 204].includes(completed.status), JSON.stringify(completed.body));

  const booking = await rest(`/bookings?id=eq.${bookingId}&select=status,billed_hours`, {
    token: state.managerToken,
  });
  assert.equal(booking.body[0]?.status, 'completed');
  assert.equal(Number(booking.body[0]?.billed_hours), 2);

  const assignment = await rest(
    `/job_assignments?booking_id=eq.${bookingId}&select=status,completed_at`,
    { token: state.managerToken },
  );
  assert.equal(assignment.body[0]?.status, 'done');
  assert.ok(assignment.body[0]?.completed_at);
});

test('receipt: the owner gets the server numbers and nobody else can read them', async () => {
  const created = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    key: `receipt-${Date.now()}`,
    body: {
      serviceSlug: 'carpet-clean',
      addressId: SEED_ADDRESS,
      scheduledStart: bookableStart(4),
      clientTotal: 85_000,
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const bookingId = created.body.booking.id;
  state.receiptBookingId = bookingId;

  const paid = await api(`/bookings/${bookingId}/payments/intents`, {
    token: state.customerToken,
    method: 'POST',
    body: { amount: 30_000, method: 'mtn_momo', kind: 'deposit' },
  });
  assert.ok([200, 201].includes(paid.status), JSON.stringify(paid.body));

  const receipt = await api(`/bookings/${bookingId}/receipt`, { token: state.customerToken });
  assert.equal(receipt.status, 200, JSON.stringify(receipt.body));
  const doc = receipt.body.receipt;
  assert.equal(doc.reference, created.body.booking.reference);
  assert.equal(doc.total, 85_000);
  assert.equal(doc.paid, 30_000);
  assert.equal(doc.balance, 55_000);
  assert.equal(doc.paymentMethod, 'mtn_momo');
  assert.equal(doc.lines.length, 1);
  assert.equal(doc.lines[0].label, 'Carpet cleaning');
  assert.equal(doc.lines[0].amount, 85_000);
  assert.equal(doc.payments.length, 1);
  assert.equal(doc.payments[0].amount, 30_000);
  assert.ok(doc.address.includes('Ntinda') || doc.address.length > 0);

  assert.equal(
    (await api(`/bookings/${bookingId}/receipt`, { token: state.otherToken })).status,
    404,
    'another customer cannot read the receipt',
  );
  assert.equal((await api(`/bookings/${bookingId}/receipt`)).status, 401, 'sign-in is required');
});

test('guest link: a hashed token shares safe fields and takes feedback once', async () => {
  const created = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    key: `guest-${Date.now()}`,
    body: {
      serviceSlug: FIXED_SERVICE,
      addressId: SEED_ADDRESS,
      scheduledStart: bookableStart(5),
      clientTotal: 85_000,
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const bookingId = created.body.booking.id;
  const reference = created.body.booking.reference;
  state.guestBookingId = bookingId;

  // Only the desk issues links, and the raw token comes back exactly once.
  assert.equal(
    (
      await api(`/bookings/${reference}/guest-link`, {
        token: state.customerToken,
        method: 'POST',
      })
    ).status,
    403,
  );
  const issued = await api(`/bookings/${reference}/guest-link`, {
    token: state.deskToken,
    method: 'POST',
  });
  assert.equal(issued.status, 201, JSON.stringify(issued.body));
  const token = issued.body.guestLink.token;
  assert.match(token, /^[0-9a-f]{64}$/);

  // The row keeps a hash, never the usable token.
  const stored = await rest(`/guest_links?booking_id=eq.${bookingId}&select=token_hash,expires_at`);
  assert.equal(stored.body.length, 1);
  assert.notEqual(stored.body[0].token_hash, token);
  assert.match(stored.body[0].token_hash, /^[0-9a-f]{64}$/);

  // The public page shows the safe fields: reference and area, never the street
  // or a phone number.
  const page = await fetch(`${API_URL}/guest/${token}`);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('cache-control'), 'no-store');
  assert.equal(page.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.equal(page.headers.get('referrer-policy'), 'no-referrer');
  const html = await page.text();
  assert.ok(html.includes(reference));
  assert.ok(html.includes('Ntinda'));
  assert.ok(!html.includes('Acacia Avenue'), 'the street address must not be exposed');
  assert.ok(!html.includes('0700000008'), 'the phone number must not be exposed');
  // The guest receipt matches the client receipt: title, issued date, support footer.
  assert.ok(html.includes(`Gabfix receipt ${reference}`), 'receipt title');
  assert.ok(html.includes('<span>Issued</span>'), 'issued date in meta');
  assert.ok(html.includes('gabfixuganda@gmail.com'), 'support contact in footer');

  // Promo and adjustments sit in the charges table before the total, like the client
  // receipt, so the charges add up to the amount due.
  await rest(`/bookings?id=eq.${bookingId}`, {
    method: 'PATCH',
    body: { promo_code: 'GAB5', promo_discount: 5000, total_price: 80000 },
  });
  const discounted = await (await fetch(`${API_URL}/guest/${token}`)).text();
  assert.ok(discounted.includes('Promo (GAB5)'), 'promo row');
  assert.ok(discounted.includes('−UGX 5,000'), 'promo amount');
  const promoAt = discounted.indexOf('Promo (GAB5)');
  assert.ok(promoAt > discounted.indexOf('<h2>Charges</h2>'), 'promo inside charges');
  assert.ok(promoAt < discounted.indexOf('<span>Total</span>'), 'promo before total');
  assert.ok(discounted.includes('UGX 80,000'), 'discounted total');
  await rest(`/bookings?id=eq.${bookingId}`, {
    method: 'PATCH',
    body: { promo_code: null, promo_discount: 0, total_price: 85000 },
  });

  const data = await api(`/guest/${token}/data`);
  assert.equal(data.status, 200);
  assert.equal(data.body.state, 'active');
  assert.equal(data.body.booking.receipt.total, 85_000);
  assert.equal(data.body.booking.receipt.balance, 85_000);
  assert.equal(data.body.booking.receipt.paymentStatus, 'unpaid');
  assert.equal(data.body.booking.area, 'Ntinda');
  assert.ok(!('line1' in (data.body.booking.address ?? {})));

  const submitFeedback = (rating, comment) =>
    fetch(`${API_URL}/guest/${token}/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rating, comment }),
    });

  // An unfinished job cannot be rated.
  assert.equal((await submitFeedback(5, 'Too early')).status, 409);

  await rest(`/bookings?id=eq.${bookingId}`, { method: 'PATCH', body: { status: 'completed' } });
  assert.equal((await submitFeedback(5, 'Spotless work')).status, 201);
  assert.equal((await submitFeedback(4, 'Changed my mind')).status, 409, 'one rating per booking');

  const used = await api(`/guest/${token}/data`);
  assert.equal(used.body.state, 'used');
  assert.equal(used.body.booking.feedback.rating, 5);
  assert.ok((await (await fetch(`${API_URL}/guest/${token}`)).text()).includes('Thanks, your feedback is received'));

  // A wrong token is indistinguishable from an unknown one and reveals nothing.
  const wrongPage = await fetch(`${API_URL}/guest/${'0'.repeat(64)}`);
  assert.equal(wrongPage.status, 200);
  assert.ok(!(await wrongPage.text()).includes(reference));
  assert.equal((await api(`/guest/${'0'.repeat(64)}/data`)).status, 404);

  // After the 30-day window the page keeps no booking details and feedback closes.
  await rest(`/guest_links?booking_id=eq.${bookingId}`, {
    method: 'PATCH',
    body: { expires_at: '2020-01-01T00:00:00Z' },
  });
  const expired = await api(`/guest/${token}/data`);
  assert.equal(expired.body.state, 'expired');
  assert.ok(!(await (await fetch(`${API_URL}/guest/${token}`)).text()).includes(reference));
  assert.equal((await submitFeedback(5, 'Late')).status, 410);

  // The desk reads the feedback; another customer and anonymous callers cannot.
  const deskList = await api('/guest-feedback', { token: state.deskToken });
  assert.equal(deskList.status, 200);
  const row = deskList.body.feedback.find((item) => item.bookingId === bookingId);
  assert.ok(row, 'the desk list includes the submitted feedback');
  assert.equal(row.rating, 5);
  assert.equal(row.reference, reference);
  assert.equal((await api('/guest-feedback', { token: state.otherToken })).status, 403);
  assert.equal((await api('/guest-feedback')).status, 401);
});

test('live tracking: the assigned technician shares one position while the job is trackable', async () => {
  const tech = await signIn('tech1@gabfix.ug');
  const roster = await rest(
    '/technician_profiles?select=user_id&display_name=eq.Daniel%20Cleaner',
  );
  const danielId = roster.body[0]?.user_id;
  assert.ok(danielId, 'Daniel is missing from the technician roster');

  // A unique street creates a fresh address row so the destination coordinates
  // belong to this booking alone.
  const created = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    key: `tracking-${Date.now()}`,
    body: {
      serviceSlug: 'carpet-clean',
      scheduledStart: bookableStart(9),
      clientTotal: 85_000,
      location: {
        street: `Tracking ${Date.now()} Road`,
        area: 'Ntinda',
        lat: 0.3476,
        lng: 32.5825,
      },
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const bookingId = created.body.booking.id;
  state.trackingBookingIds.push(bookingId);
  const addressRow = await rest(`/bookings?select=address_id&id=eq.${bookingId}`);
  if (addressRow.body[0]?.address_id) state.trackingAddressIds.push(addressRow.body[0].address_id);

  const assigned = await rest('/rpc/assign_booking_team', {
    token: state.managerToken,
    method: 'POST',
    body: { p_booking: bookingId, p_lead_technician: danielId, p_helper_technicians: [] },
  });
  assert.equal(assigned.status, 200, JSON.stringify(assigned.body));

  // Confirmed (not yet travelling): the destination is known, the cleaner's
  // position is not shared yet.
  const early = await api(`/bookings/${bookingId}/tracking`, { token: state.customerToken });
  assert.equal(early.status, 200, JSON.stringify(early.body));
  assert.equal(early.body.status, 'confirmed');
  assert.equal(early.body.destination?.lat, 0.3476);
  assert.equal(early.body.destination?.label, 'Ntinda');
  assert.equal(early.body.cleaner?.lat, undefined, 'no position before the trip starts');

  // Another customer cannot read this booking at all.
  assert.equal((await api(`/bookings/${bookingId}/tracking`, { token: state.otherToken })).status, 404);

  // Pings are refused before the job is trackable.
  const tooEarly = await api('/technician/location', {
    token: tech.token,
    method: 'POST',
    body: { bookingId, lat: 0.3401, lng: 32.5901 },
  });
  assert.equal(tooEarly.status, 403, JSON.stringify(tooEarly.body));
  assert.equal(tooEarly.body.error.code, 'not_allowed');

  const onTheWay = await rest('/rpc/set_booking_on_the_way', {
    token: tech.token,
    method: 'POST',
    body: { p_booking: bookingId },
  });
  assert.ok([200, 204].includes(onTheWay.status), JSON.stringify(onTheWay.body));

  const badCoords = await api('/technician/location', {
    token: tech.token,
    method: 'POST',
    body: { bookingId, lat: 120, lng: 32.5 },
  });
  assert.equal(badCoords.status, 400, 'lat outside -90..90 is refused');

  const capturedAt = new Date().toISOString();
  const ping = await api('/technician/location', {
    token: tech.token,
    method: 'POST',
    body: { bookingId, lat: 0.3401, lng: 32.5901, accuracy: 8, heading: 90, speed: 6, capturedAt },
  });
  assert.equal(ping.status, 200, JSON.stringify(ping.body));
  assert.equal(ping.body.ok, true);

  // A second ping inside the 4 s window is acknowledged and dropped.
  const throttled = await api('/technician/location', {
    token: tech.token,
    method: 'POST',
    body: { bookingId, lat: 0.3402, lng: 32.5902 },
  });
  assert.equal(throttled.status, 200);
  assert.equal(throttled.body.skipped, 'rate');

  const live = await api(`/bookings/${bookingId}/tracking`, { token: state.customerToken });
  assert.equal(live.status, 200, JSON.stringify(live.body));
  assert.equal(live.body.status, 'on_the_way');
  assert.equal(live.body.cleaner?.lat, 0.3401);
  assert.equal(live.body.cleaner?.lng, 32.5901);
  assert.equal(live.body.cleaner?.name, 'Daniel Cleaner');
  assert.equal(live.body.cleaner?.initials, 'DC');
  assert.ok(Number(live.body.etaMinutes) >= 1, 'an ETA is estimated from the distance');

  // Only one row is ever stored, and finishing the job deletes it.
  const rows = await rest(`/technician_locations?select=technician_id&booking_id=eq.${bookingId}`);
  assert.equal(rows.body.length, 1, 'one latest position per technician');

  const started = await rest('/rpc/start_job', {
    token: tech.token,
    method: 'POST',
    body: { p_booking: bookingId },
  });
  assert.ok([200, 204].includes(started.status), JSON.stringify(started.body));

  const completed = await rest('/rpc/complete_job', {
    token: tech.token,
    method: 'POST',
    body: { p_booking: bookingId, p_billed_hours: 2 },
  });
  assert.ok([200, 204].includes(completed.status), JSON.stringify(completed.body));

  const cleared = await rest(`/technician_locations?select=technician_id&booking_id=eq.${bookingId}`);
  assert.equal(cleared.body.length, 0, 'the position is deleted when the job completes');

  const afterDone = await api(`/bookings/${bookingId}/tracking`, { token: state.customerToken });
  assert.equal(afterDone.status, 200);
  assert.equal(afterDone.body.status, 'completed');
  assert.equal(afterDone.body.cleaner?.lat, undefined, 'no position is shared after the job ends');
});

// --- H1 laundry operator workspace (D18) -------------------------------------

test('laundry: walk-in order totals, payments, stages, ticket and permissions', async () => {
  const created = await rest('/rpc/laundry_create_order', {
    token: state.laundryToken,
    method: 'POST',
    body: {
      p_walk_in_name: 'Contract Walker',
      p_walk_in_phone: '0771234567',
      p_notes: 'two shirts and wash-and-fold',
      p_weight_kg: 3.5,
      p_piece_count: 3,
      p_lines: [
        { description: 'Shirt', quantity: 2, unit: 'item', unit_price: 3000 },
        { description: 'Wash and fold', quantity: 3.5, unit: 'kg', unit_price: 5000 },
      ],
    },
  });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const order = created.body;
  assert.match(order.reference, /^LDY-\d{5}$/);
  assert.equal(Number(order.total), 23500);
  assert.equal(Number(order.balance), 23500);
  state.laundryOrderIds.push(order.id);

  // A second order gets a fresh, non-reused reference.
  const second = await rest('/rpc/laundry_create_order', {
    token: state.laundryToken,
    method: 'POST',
    body: {
      p_walk_in_name: 'Second Walker',
      p_lines: [{ description: 'Trouser', quantity: 1, unit: 'item', unit_price: 4000 }],
    },
  });
  assert.equal(second.status, 200, JSON.stringify(second.body));
  assert.notEqual(second.body.reference, order.reference);
  state.laundryOrderIds.push(second.body.id);

  // Manager and admin are read-only: manager read succeeds, manager write and the
  // rule-bearing RPC are refused.
  const managerRead = await rest(`/laundry_order_summary?id=eq.${order.id}&select=*`, {
    token: state.managerToken,
  });
  assert.equal(managerRead.status, 200, JSON.stringify(managerRead.body));
  assert.equal(managerRead.body.length, 1);
  assert.equal(Number(managerRead.body[0].total), 23500);

  const managerInsert = await rest('/laundry_orders', {
    token: state.managerToken,
    method: 'POST',
    body: { walk_in_name: 'Manager intake' },
  });
  assert.equal(managerInsert.status, 403, JSON.stringify(managerInsert.body));

  const managerRpc = await rest('/rpc/laundry_create_order', {
    token: state.managerToken,
    method: 'POST',
    body: { p_walk_in_name: 'Manager intake' },
  });
  assert.equal(managerRpc.status, 403, JSON.stringify(managerRpc.body));

  const customerRpc = await rest('/rpc/laundry_create_order', {
    token: state.customerToken,
    method: 'POST',
    body: { p_walk_in_name: 'Customer intake' },
  });
  assert.equal(customerRpc.status, 403, JSON.stringify(customerRpc.body));

  // Part payment updates paid/balance but never the stage.
  const part = await rest('/rpc/laundry_record_payment', {
    token: state.laundryToken,
    method: 'POST',
    body: { p_order: order.id, p_amount: 10000, p_method: 'cash', p_note: 'deposit' },
  });
  assert.equal(part.status, 200, JSON.stringify(part.body));
  assert.equal(Number(part.body.paid), 10000);
  assert.equal(Number(part.body.balance), 13500);
  assert.equal(part.body.status, 'received');

  const summary = await rest(`/laundry_order_summary?id=eq.${order.id}&select=*`, {
    token: state.laundryToken,
  });
  assert.equal(Number(summary.body[0].paid), 10000);
  assert.equal(Number(summary.body[0].balance), 13500);
  assert.equal(summary.body[0].part_paid, true);

  // Over-balance payment is refused.
  const over = await rest('/rpc/laundry_record_payment', {
    token: state.laundryToken,
    method: 'POST',
    body: { p_order: order.id, p_amount: 999999, p_method: 'cash' },
  });
  assert.equal(over.status, 400, JSON.stringify(over.body));

  // Skipping and going backwards are refused.
  const skip = await rest('/rpc/laundry_set_stage', {
    token: state.laundryToken,
    method: 'POST',
    body: { p_order: order.id, p_status: 'drying' },
  });
  assert.equal(skip.status, 400, JSON.stringify(skip.body));

  for (const status of ['washing', 'drying', 'ready', 'delivered']) {
    const moved = await rest('/rpc/laundry_set_stage', {
      token: state.laundryToken,
      method: 'POST',
      body: { p_order: order.id, p_status: status },
    });
    assert.equal(moved.status, 200, `${status}: ${JSON.stringify(moved.body)}`);
    assert.equal(moved.body.status, status);
  }

  const delivered = await rest(`/laundry_orders?id=eq.${order.id}&select=status,delivered_at`, {
    token: state.laundryToken,
  });
  assert.equal(delivered.body[0]?.status, 'delivered');
  assert.ok(delivered.body[0]?.delivered_at);

  // Delivered is terminal for both stage and edit.
  const again = await rest('/rpc/laundry_set_stage', {
    token: state.laundryToken,
    method: 'POST',
    body: { p_order: order.id, p_status: 'delivered' },
  });
  assert.equal(again.status, 400, JSON.stringify(again.body));

  const edit = await rest('/rpc/laundry_update_order', {
    token: state.laundryToken,
    method: 'POST',
    body: { p_order: order.id, p_lines: [] },
  });
  assert.equal(edit.status, 400, JSON.stringify(edit.body));

  // Ticket carries the shop payload and none of the booking/VAT/guest fields.
  const ticket = await rest('/rpc/laundry_ticket', {
    token: state.laundryToken,
    method: 'POST',
    body: { p_order: order.id },
  });
  assert.equal(ticket.status, 200, JSON.stringify(ticket.body));
  assert.equal(ticket.body.reference, order.reference);
  assert.equal(Number(ticket.body.total), 23500);
  assert.equal(Number(ticket.body.balance), 13500);
  assert.equal(ticket.body.part_paid, true);
  assert.equal(ticket.body.lines.length, 2);
  for (const forbidden of ['vat', 'technician', 'guest_token', 'booking_id']) {
    assert.equal(Object.hasOwn(ticket.body, forbidden), false, `${forbidden} leaked into the ticket`);
  }
});

test('laundry: price list and machine writes stay with the operator', async () => {
  const price = await rest('/laundry_price_list', {
    token: state.laundryToken,
    method: 'POST',
    body: { name: `Contract item ${Date.now()}`, unit: 'item', unit_price: 2500, sort_order: 900 },
  });
  assert.equal(price.status, 201, JSON.stringify(price.body));
  const priceId = Array.isArray(price.body) ? price.body[0]?.id : price.body?.id;

  const managerPrice = await rest('/laundry_price_list', {
    token: state.managerToken,
    method: 'POST',
    body: { name: 'Manager price', unit: 'item', unit_price: 1000, sort_order: 901 },
  });
  assert.equal(managerPrice.status, 403, JSON.stringify(managerPrice.body));

  const read = await rest('/laundry_price_list?select=id,name', { token: state.managerToken });
  assert.equal(read.status, 200);

  if (priceId) await rest(`/laundry_price_list?id=eq.${priceId}`, { method: 'DELETE' });

  const machine = await rest('/equipment', {
    token: state.laundryToken,
    method: 'POST',
    body: { name: `Contract washer ${Date.now()}`, type: 'washer' },
  });
  assert.equal(machine.status, 201, JSON.stringify(machine.body));
  const machineId = Array.isArray(machine.body) ? machine.body[0]?.id : machine.body?.id;
  if (machineId) {
    const log = await rest('/machine_logs', {
      token: state.laundryToken,
      method: 'POST',
      body: { equipment_id: machineId, action: 'start' },
    });
    assert.equal(log.status, 201, JSON.stringify(log.body));
    await rest(`/machine_logs?equipment_id=eq.${machineId}`, { method: 'DELETE' });
    await rest(`/equipment?id=eq.${machineId}`, { method: 'DELETE' });
  }
});

// --- Booking.md Section 10: the two-stage form, the default fallback, snapshots ---- //

/** The Stage 1 schema every test below books against. */
const CONTRACT_SCHEMA = {
  id: 'contract-forms',
  version: 1,
  heading: 'Tell us about the job',
  mediaRequired: false,
  sections: [
    {
      id: 'scope',
      title: 'Job scope',
      fields: [
        { id: 'gate', type: 'boolean', label: 'Anything unusual?', required: false },
        {
          id: 'hidden_req',
          type: 'text',
          label: 'Describe it',
          required: true,
          showIf: { fieldId: 'gate', op: 'truthy' },
        },
        { id: 'note', type: 'textarea', label: 'Notes', required: false },
      ],
    },
  ],
  booking: {
    details: { heading: 'Tell us about the job' },
    extras: {
      enabled: true,
      items: [
        { id: 'deep_oven', name: 'Deep oven', minutes: 20, price: 7_500, active: true },
        { id: 'retired', name: 'Retired extra', minutes: 10, price: 1_000, active: false },
      ],
    },
  },
};

const currentForm = async (slug) => {
  const form = await api(`/services/${slug}/form`);
  assert.equal(form.status, 200, JSON.stringify(form.body));
  return form.body.definition;
};

/** Publishes a new current version for the fixture category, retiring the old one. */
const publishCategoryForm = async (schema, version) => {
  await rest(
    `/service_form_definitions?category_id=eq.${formFixtures.categoryId}&is_current=eq.true`,
    { method: 'PATCH', body: { is_current: false } },
  );
  const inserted = await rest('/service_form_definitions', {
    method: 'POST',
    prefer: 'return=representation',
    body: {
      category_id: formFixtures.categoryId,
      version,
      schema: { ...schema, version },
      is_current: true,
    },
  });
  assert.equal(inserted.status, 201, JSON.stringify(inserted.body));
  return inserted.body[0];
};

const bookingBody = (definition, extra = {}) => ({
  serviceSlug: formFixtures.serviceSlugs[0],
  addressId: SEED_ADDRESS,
  scheduledStart: bookableStart(),
  clientTotal: 0,
  details: {
    frequency: 'weekly',
    cleaners: 2,
    hours: 3,
    materials: true,
    instructions: 'Gate code 1234',
  },
  scope: { answers: { gate: false, note: 'Second floor' } },
  form: { definitionId: definition.id, version: definition.version },
  ...extra,
});

test('a new category is seeded with a booking form and its services inherit it', async () => {
  const category = await rest('/categories', {
    method: 'POST',
    prefer: 'return=representation',
    body: { slug: formFixtures.categorySlug, name: 'Contract forms probe', display_order: 99, active: true },
  });
  assert.equal(category.status, 201, JSON.stringify(category.body));
  formFixtures.categoryId = category.body[0].id;

  // The insert trigger copies the default, so a category is never formless.
  const seeded = await rest(
    `/service_form_definitions?select=id,version&category_id=eq.${formFixtures.categoryId}&is_current=eq.true`,
  );
  assert.equal(seeded.body.length, 1, 'the category trigger must seed a form');

  for (const suffix of ['one', 'two']) {
    const slug = `${formFixtures.categorySlug}-${suffix}`;
    const service = await rest('/services', {
      method: 'POST',
      prefer: 'return=representation',
      body: {
        category_id: formFixtures.categoryId,
        slug,
        name: `Contract service ${suffix}`,
        pricing_type: 'fixed',
        price: 120_000,
        duration_minutes: 90,
        active: true,
      },
    });
    assert.equal(service.status, 201, JSON.stringify(service.body));
    formFixtures.serviceIds.push(service.body[0].id);
    formFixtures.serviceSlugs.push(slug);
  }

  const definition = await currentForm(formFixtures.serviceSlugs[0]);
  assert.ok(definition, 'a service in a new category must inherit its form');
  assert.equal(definition.categoryId, formFixtures.categoryId);
});

test('deleting the category form falls back to the global default', async () => {
  await rest(`/service_form_definitions?category_id=eq.${formFixtures.categoryId}`, {
    method: 'DELETE',
  });

  const definition = await currentForm(formFixtures.serviceSlugs[0]);
  assert.ok(definition, 'a service must never reach the client without a form');
  assert.equal(definition.categoryId, null, 'the served form is the global default');
  assert.equal(definition.schema.id, 'default');
});

test('a required field hidden by showIf does not block the booking', async () => {
  const definition = await publishCategoryForm(CONTRACT_SCHEMA, 1);

  const created = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    body: bookingBody(definition),
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  formFixtures.bookingIds.push(created.body.booking.id);
});

test('a required field that is visible and blank is rejected', async () => {
  const definition = await currentForm(formFixtures.serviceSlugs[0]);
  const rejected = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    body: bookingBody(definition, {
      scope: { answers: { gate: true, hidden_req: '   ' } },
    }),
  });
  assert.equal(rejected.status, 400, JSON.stringify(rejected.body));
  assert.equal(rejected.body.error.code, 'invalid_form_answers');
});

test('publishing a new version makes an old definition id stale', async () => {
  const stale = await currentForm(formFixtures.serviceSlugs[0]);
  await publishCategoryForm(CONTRACT_SCHEMA, 2);

  const rejected = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    body: bookingBody(stale),
  });
  assert.equal(rejected.status, 409, JSON.stringify(rejected.body));
  assert.equal(rejected.body.error.code, 'form_version_stale');
});

test('an inactive extra is refused', async () => {
  const definition = await currentForm(formFixtures.serviceSlugs[0]);
  const rejected = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    body: bookingBody(definition, { addOns: ['retired'] }),
  });
  assert.equal(rejected.status, 400, JSON.stringify(rejected.body));
  assert.equal(rejected.body.error.code, 'invalid_extra');
});

test('the snapshot keeps details, extras and only the visible answers', async () => {
  const definition = await currentForm(formFixtures.serviceSlugs[0]);
  const created = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    body: bookingBody(definition, { addOns: ['deep_oven'] }),
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const bookingId = created.body.booking.id;
  formFixtures.bookingIds.push(bookingId);

  // A fixed service charges its price plus the extras the customer kept.
  assert.equal(Number(created.body.booking.total), 127_500);

  const snapshots = await rest(
    `/booking_form_snapshots?select=details,extras,answers,service_id&booking_id=eq.${bookingId}`,
  );
  assert.equal(snapshots.body.length, 1);
  const [snapshot] = snapshots.body;
  assert.equal(snapshot.service_id, formFixtures.serviceIds[0]);
  assert.equal(snapshot.details.frequency, 'weekly');
  assert.equal(snapshot.details.cleaners, 2);
  assert.equal(snapshot.details.instructions, 'Gate code 1234');
  assert.equal(snapshot.extras.length, 1);
  assert.equal(snapshot.extras[0].name, 'Deep oven');
  assert.equal(snapshot.extras[0].price, 7_500);
  assert.equal(snapshot.answers.note, 'Second floor');
  assert.equal(
    Object.hasOwn(snapshot.answers, 'hidden_req'),
    false,
    'a hidden field must not be stored',
  );
});

test('a two-service booking writes one snapshot per service', async () => {
  const definition = await currentForm(formFixtures.serviceSlugs[0]);
  const created = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    body: {
      ...bookingBody(definition, { details: undefined }),
      serviceSlug: undefined,
      items: [
        { serviceId: formFixtures.serviceSlugs[0], quantity: 1 },
        { serviceId: formFixtures.serviceSlugs[1], quantity: 1 },
      ],
      scheduledStart: bookableStart(9),
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const bookingId = created.body.booking.id;
  formFixtures.bookingIds.push(bookingId);

  const snapshots = await rest(
    `/booking_form_snapshots?select=service_id&booking_id=eq.${bookingId}`,
  );
  assert.equal(snapshots.body.length, 2, 'every service keeps its own answers');
  assert.deepEqual(
    snapshots.body.map((row) => row.service_id).sort(),
    [...formFixtures.serviceIds].sort(),
  );
});
