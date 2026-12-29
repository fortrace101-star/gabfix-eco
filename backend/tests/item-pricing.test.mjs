// Size-based fixed pricing (item-based fixed pricing).
//
// A fixed service with active items is priced by the picked items and quantities.
// The server checks every item and takes every price and duration from the
// database. This file runs against the local stack: start it first with
// `npx supabase start` and `npx supabase functions serve api`.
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
const API_URL = `${SUPABASE_URL}/functions/v1/api`;

const stamp = `${Date.now()}`;
const state = {
  customerToken: '',
  customerProfileId: '',
  deskToken: '',
  categoryId: '',
  serviceId: '',
  serviceSlug: `item-test-${stamp}`,
  plainId: '',
  plainSlug: `item-plain-${stamp}`,
  hourlyId: '',
  hourlySlug: `item-hourly-${stamp}`,
  quoteId: '',
  quoteSlug: `item-quote-${stamp}`,
  otherServiceId: '',
  otherServiceSlug: `item-other-${stamp}`,
  singleId: '',
  doubleId: '',
  kingId: '',
  inactiveId: '',
  otherOptionId: '',
  promoId: '',
  promoCode: `ITEM${stamp.slice(-6)}`.toUpperCase(),
  bookingIds: [],
  guestUrl: '',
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
function bookableStart(minOffset = 8) {
  const now = new Date();
  for (let offset = minOffset; offset < minOffset + 14; offset += 1) {
    const day = new Date(now.getTime() + offset * 86_400_000);
    const weekday = day.getUTCDay();
    if (weekday >= 1 && weekday <= 6) return `${day.toISOString().slice(0, 10)}T10:00:00+03:00`;
  }
  throw new Error('No bookable weekday found');
}

const address = { street: 'Plot 11, Item Test Road', area: 'Ntinda' };

const createService = async (slug, name, pricingType, price, duration) => {
  const created = await rest('/services', {
    method: 'POST',
    prefer: 'return=representation',
    body: {
      category_id: state.categoryId,
      slug,
      name,
      pricing_type: pricingType,
      price,
      duration_minutes: duration,
      active: true,
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  return created.body[0];
};

const createOption = async (body) => {
  const created = await rest('/service_options', {
    method: 'POST',
    prefer: 'return=representation',
    body,
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  return created.body[0];
};

before(async () => {
  const health = await fetch(`${API_URL}/health`);
  assert.equal(health.status, 200, `API is not serving at ${API_URL}`);

  const customer = await signIn('customer@gabfix.ug');
  state.customerToken = customer.token;
  state.deskToken = (await signIn('desk@gabfix.ug')).token;
  const profile = await rest(`/profiles?select=id&auth_user_id=eq.${customer.userId}`);
  state.customerProfileId = profile.body[0].id;
  assert.ok(state.customerToken && state.deskToken && state.customerProfileId, 'seed data missing');

  const category = await rest('/categories', {
    method: 'POST',
    prefer: 'return=representation',
    body: { slug: `item-pricing-${stamp}`, name: 'Item pricing probe', display_order: 98, active: true },
  });
  assert.equal(category.status, 201, JSON.stringify(category.body));
  state.categoryId = category.body[0].id;

  // One current form for the category: one add-on (10,000 / 30 min) and one optional note.
  await rest(`/service_form_definitions?category_id=eq.${state.categoryId}&is_current=eq.true`, {
    method: 'PATCH',
    body: { is_current: false },
  });
  const definition = await rest('/service_form_definitions', {
    method: 'POST',
    prefer: 'return=representation',
    body: {
      category_id: state.categoryId,
      version: 1,
      is_current: true,
      schema: {
        id: 'item-pricing-form',
        version: 1,
        heading: 'Tell us about the job',
        mediaRequired: false,
        sections: [
          {
            id: 'scope',
            title: 'Job scope',
            fields: [{ id: 'note', type: 'textarea', label: 'Notes', required: false }],
          },
        ],
        booking: {
          details: {},
          extras: {
            enabled: true,
            items: [{ id: 'addon_1', name: 'Deep clean', minutes: 30, price: 10_000, active: true }],
          },
        },
      },
    },
  });
  assert.equal(definition.status, 201, JSON.stringify(definition.body));

  const service = await createService(state.serviceSlug, 'Item priced service', 'fixed', 50_000, 60);
  state.serviceId = service.id;
  state.singleId = (
    await createOption({
      service_id: state.serviceId,
      name: 'Single',
      price: 30_000,
      duration_minutes: 45,
      max_quantity: 10,
      display_order: 0,
    })
  ).id;
  state.doubleId = (
    await createOption({
      service_id: state.serviceId,
      name: 'Double',
      price: 45_000,
      duration_minutes: 60,
      max_quantity: 10,
      display_order: 1,
    })
  ).id;
  state.kingId = (
    await createOption({
      service_id: state.serviceId,
      name: 'King',
      price: 60_000,
      duration_minutes: 75,
      max_quantity: 2,
      display_order: 2,
    })
  ).id;
  state.inactiveId = (
    await createOption({
      service_id: state.serviceId,
      name: 'Retired size',
      price: 10_000,
      duration_minutes: 20,
      max_quantity: 5,
      display_order: 3,
      active: false,
    })
  ).id;
  await rest(`/services?id=eq.${state.serviceId}`, {
    method: 'PATCH',
    body: { items_title: 'Choose your mattress size' },
  });

  const plain = await createService(state.plainSlug, 'Plain fixed service', 'fixed', 80_000, 90);
  state.plainId = plain.id;
  const hourly = await createService(state.hourlySlug, 'Hourly service', 'hourly', 45_000, 60);
  state.hourlyId = hourly.id;
  const quote = await createService(state.quoteSlug, 'Quote service', 'quote', 0, 60);
  state.quoteId = quote.id;
  const other = await createService(state.otherServiceSlug, 'Other item service', 'fixed', 20_000, 30);
  state.otherServiceId = other.id;
  state.otherOptionId = (
    await createOption({
      service_id: state.otherServiceId,
      name: 'Other item',
      price: 20_000,
      duration_minutes: 30,
      max_quantity: 5,
      display_order: 0,
    })
  ).id;

  const promo = await rest('/promo_codes', {
    method: 'POST',
    prefer: 'return=representation',
    body: {
      code: state.promoCode,
      title: 'Item pricing promo',
      caption: 'Test only',
      kind: 'percent',
      value: 10,
      scope: 'services',
      service_slugs: [state.serviceSlug],
      max_redemptions: 10,
      per_customer_limit: 10,
      active: true,
      show_on_dashboard: false,
    },
  });
  assert.equal(promo.status, 201, JSON.stringify(promo.body));
  state.promoId = promo.body[0].id;
});

after(async () => {
  for (const id of state.bookingIds) {
    await rest(`/bookings?id=eq.${id}`, { method: 'DELETE' });
  }
  if (state.promoId) await rest(`/promo_codes?id=eq.${state.promoId}`, { method: 'DELETE' });
  if (state.categoryId) {
    await rest(`/service_form_definitions?category_id=eq.${state.categoryId}`, { method: 'DELETE' });
    await rest(`/services?category_id=eq.${state.categoryId}`, { method: 'DELETE' });
    await rest(`/categories?id=eq.${state.categoryId}`, { method: 'DELETE' });
  }
});

const itemBookingBody = (options, extra = {}) => ({
  items: [{ serviceId: state.serviceSlug, quantity: 1, options }],
  location: address,
  scheduledStart: bookableStart(9),
  clientTotal: 0,
  ...extra,
});

// --- Slice 1: database trigger -------------------------------------------------

test('items: the cheapest active item drives services.price', async () => {
  const row = await rest(`/services?select=price&id=eq.${state.serviceId}`);
  assert.equal(Number(row.body[0].price), 30_000, '50,000 was replaced by the cheapest item');
});

test('items: deactivating the cheapest item moves the price; deactivating all keeps it', async () => {
  const trigger = await createService(`item-trigger-${stamp}`, 'Trigger probe', 'fixed', 50_000, 60);
  const low = await createOption({
    service_id: trigger.id,
    name: 'Low',
    price: 40_000,
    duration_minutes: 30,
    display_order: 0,
  });
  const high = await createOption({
    service_id: trigger.id,
    name: 'High',
    price: 60_000,
    duration_minutes: 60,
    display_order: 1,
  });
  const priceOf = async () =>
    Number((await rest(`/services?select=price&id=eq.${trigger.id}`)).body[0].price);

  assert.equal(await priceOf(), 40_000);
  await rest(`/service_options?id=eq.${low.id}`, { method: 'PATCH', body: { active: false } });
  assert.equal(await priceOf(), 60_000);
  await rest(`/service_options?id=eq.${high.id}`, { method: 'PATCH', body: { active: false } });
  assert.equal(await priceOf(), 60_000, 'no active item leaves the price unchanged');
});

// --- Slice 2: catalogue --------------------------------------------------------

test('catalogue: a fixed service returns active items in order and the from-price', async () => {
  const one = await api(`/services/${state.serviceSlug}`);
  assert.equal(one.status, 200, JSON.stringify(one.body));
  const service = one.body.service;
  assert.equal(service.itemsTitle, 'Choose your mattress size');
  assert.deepEqual(
    service.items.map((item) => item.name),
    ['Single', 'Double', 'King'],
    'active items come in display order; the inactive item is left out',
  );
  assert.equal(service.fixedPrice, 30_000);
  assert.equal(service.basePrice, 30_000);
  const single = service.items[0];
  assert.equal(single.price, 30_000);
  assert.equal(single.durationMinutes, 45);
  assert.equal(single.maxQuantity, 10);
  assert.equal(single.displayOrder, 0);
  assert.ok(!service.items.some((item) => item.name === 'Retired size'));

  const list = await api('/services');
  assert.equal(list.status, 200, JSON.stringify(list.body));
  const listed = list.body.services.find((row) => row.slug === state.serviceSlug);
  assert.equal(listed.items.length, 3);
  assert.equal(listed.fixedPrice, 30_000);
  const plain = list.body.services.find((row) => row.slug === state.plainSlug);
  assert.deepEqual(plain.items, []);
  assert.equal(plain.fixedPrice, 80_000);
  const hourly = list.body.services.find((row) => row.slug === state.hourlySlug);
  assert.deepEqual(hourly.items, []);
  assert.equal(hourly.basePrice, 45_000);
});

// --- Slice 3: POST /bookings ---------------------------------------------------

test('a service without items books at the same price and length as before', async () => {
  const created = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    key: `item-plain-${Date.now()}`,
    body: { serviceSlug: state.plainSlug, location: address, scheduledStart: bookableStart(10), clientTotal: 0 },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  state.bookingIds.push(created.body.booking.id);
  assert.equal(created.body.booking.total, 80_000);
  assert.equal(created.body.priceBreakdown.base, 80_000);
  assert.equal(created.body.priceBreakdown.minutes, 90);
  const start = new Date(created.body.booking.scheduledStart).getTime();
  const end = new Date(created.body.booking.scheduledEnd).getTime();
  assert.equal((end - start) / 60_000, 90);

  const lines = await rest(`/booking_items?select=quantity,price,option_id,option_name&booking_id=eq.${created.body.booking.id}`);
  assert.equal(lines.body.length, 1);
  assert.equal(lines.body[0].option_id, null);
  assert.equal(lines.body[0].option_name, null);
});

test('mixed items and quantities give the right total and visit length', async () => {
  const created = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    key: `item-mix-${Date.now()}`,
    body: itemBookingBody([
      { optionId: state.singleId, quantity: 2 },
      { optionId: state.kingId, quantity: 1 },
    ]),
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  state.bookingIds.push(created.body.booking.id);
  assert.equal(created.body.booking.total, 120_000);
  assert.equal(created.body.priceBreakdown.base, 120_000);
  assert.equal(created.body.priceBreakdown.addOns, 0);
  assert.equal(created.body.priceBreakdown.minutes, 2 * 45 + 75);
  const start = new Date(created.body.booking.scheduledStart).getTime();
  const end = new Date(created.body.booking.scheduledEnd).getTime();
  assert.equal((end - start) / 60_000, 165);

  const lines = await rest(
    `/booking_items?select=quantity,price,option_id,option_name&booking_id=eq.${created.body.booking.id}&order=option_name`,
  );
  assert.deepEqual(
    lines.body.map((row) => ({
      name: row.option_name,
      quantity: row.quantity,
      price: Number(row.price),
    })),
    [
      { name: 'King', quantity: 1, price: 60_000 },
      { name: 'Single', quantity: 2, price: 30_000 },
    ],
  );
});

test('several lines for one service charge add-ons once and save one snapshot', async () => {
  const created = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    key: `item-lines-${Date.now()}`,
    body: {
      items: [
        { serviceId: state.serviceSlug, quantity: 1, options: [{ optionId: state.singleId, quantity: 2 }] },
        { serviceId: state.serviceSlug, quantity: 1, options: [{ optionId: state.kingId, quantity: 1 }] },
      ],
      addOns: ['addon_1'],
      scope: { answers: { note: 'Two lines' } },
      location: address,
      scheduledStart: bookableStart(11),
      clientTotal: 0,
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  state.bookingIds.push(created.body.booking.id);
  assert.equal(created.body.priceBreakdown.base, 120_000);
  assert.equal(created.body.priceBreakdown.addOns, 10_000, 'add-ons are charged once per booking');
  assert.equal(created.body.booking.total, 130_000);
  assert.equal(created.body.priceBreakdown.minutes, 2 * 45 + 75 + 30);

  const snapshots = await rest(
    `/booking_form_snapshots?select=id&booking_id=eq.${created.body.booking.id}`,
  );
  assert.equal(snapshots.body.length, 1, 'one form snapshot per service per booking');
});

test('add-ons are charged once and the promo applies once (with two lines)', async () => {
  const created = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    key: `item-promo-${Date.now()}`,
    body: {
      items: [
        { serviceId: state.serviceSlug, quantity: 1, options: [{ optionId: state.singleId, quantity: 2 }] },
        { serviceId: state.serviceSlug, quantity: 1, options: [{ optionId: state.kingId, quantity: 1 }] },
      ],
      addOns: ['addon_1'],
      promoCode: state.promoCode,
      scope: { answers: { note: 'Promo line' } },
      location: address,
      scheduledStart: bookableStart(12),
      clientTotal: 0,
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  state.bookingIds.push(created.body.booking.id);
  assert.equal(created.body.priceBreakdown.base, 120_000);
  assert.equal(created.body.priceBreakdown.addOns, 10_000);
  assert.equal(created.body.priceBreakdown.promoDiscount, 13_000, '10% of items + add-ons');
  assert.equal(created.body.booking.total, 117_000);
  const saved = await rest(`/bookings?select=total_price,promo_discount&id=eq.${created.body.booking.id}`);
  assert.equal(Number(saved.body[0].total_price), 117_000);
  assert.equal(Number(saved.body[0].promo_discount), 13_000);
});

test('refusals: missing, empty, deactivated, other-service, over-limit, zero, fraction, duplicate', async () => {
  const oldApp = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    body: { items: [{ serviceId: state.serviceSlug, quantity: 1 }], location: address, scheduledStart: bookableStart(13), clientTotal: 0 },
  });
  assert.equal(oldApp.status, 409, JSON.stringify(oldApp.body));
  assert.equal(oldApp.body.error.code, 'items_required');
  assert.equal(oldApp.body.error.message, 'Update the Gabfix app to book this service.');

  const emptyBody = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    body: itemBookingBody([]),
  });
  assert.equal(emptyBody.status, 409, JSON.stringify(emptyBody.body));
  assert.equal(emptyBody.body.error.code, 'items_required');

  const cases = [
    [{ optionId: state.inactiveId, quantity: 1 }],
    [{ optionId: state.kingId, quantity: 1 }, { optionId: state.otherOptionId, quantity: 1 }],
    [{ optionId: state.kingId, quantity: 3 }],
    [{ optionId: state.singleId, quantity: 0 }],
    [{ optionId: state.singleId, quantity: 1.5 }],
    [{ optionId: state.singleId, quantity: 1 }, { optionId: state.singleId, quantity: 1 }],
  ];
  for (const options of cases) {
    const refused = await api('/bookings', {
      token: state.customerToken,
      method: 'POST',
      body: itemBookingBody(options),
    });
    assert.equal(refused.status, 400, `${JSON.stringify(options)} -> ${JSON.stringify(refused.body)}`);
    assert.equal(refused.body.error.code, 'item_invalid');
  }
});

test('a used item cannot be deleted (on delete restrict)', async () => {
  const used = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    key: `item-used-${Date.now()}`,
    body: itemBookingBody([{ optionId: state.singleId, quantity: 1 }]),
  });
  assert.equal(used.status, 201, JSON.stringify(used.body));
  state.bookingIds.push(used.body.booking.id);

  const deleted = await rest(`/service_options?id=eq.${state.singleId}`, { method: 'DELETE' });
  assert.ok(deleted.status >= 400, `delete should fail, got ${deleted.status}`);
  const still = await rest(`/service_options?select=id&id=eq.${state.singleId}`);
  assert.equal(still.body.length, 1);
});

test('changing an item price leaves an existing booking and its saved name and price unchanged', async () => {
  const created = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    key: `item-price-${Date.now()}`,
    body: itemBookingBody([
      { optionId: state.singleId, quantity: 2 },
      { optionId: state.kingId, quantity: 1 },
    ]),
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const bookingId = created.body.booking.id;
  state.bookingIds.push(bookingId);
  assert.equal(created.body.booking.total, 120_000);

  await rest(`/service_options?id=eq.${state.singleId}`, {
    method: 'PATCH',
    body: { price: 35_000, name: 'Single large' },
  });
  const servicePrice = await rest(`/services?select=price&id=eq.${state.serviceId}`);
  assert.equal(Number(servicePrice.body[0].price), 35_000, 'trigger follows the cheapest active item');

  const rows = await rest(
    `/booking_items?select=quantity,price,option_name&booking_id=eq.${bookingId}&option_name=eq.Single`,
  );
  assert.equal(rows.body.length, 1);
  assert.equal(Number(rows.body[0].price), 30_000);
  assert.equal(rows.body[0].option_name, 'Single');

  const receipt = await api(`/bookings/${bookingId}/receipt`, { token: state.customerToken });
  assert.equal(receipt.status, 200, JSON.stringify(receipt.body));
  assert.equal(receipt.body.receipt.total, 120_000);
  assert.equal(receipt.body.receipt.lines.length, 2);
  const singleLine = receipt.body.receipt.lines.find((line) => line.label === 'Single');
  assert.ok(singleLine, 'the receipt keeps the saved item name');
  assert.equal(singleLine.quantity, 2);
  assert.equal(singleLine.unitPrice, 30_000);
  assert.equal(singleLine.amount, 60_000);
  assert.equal(singleLine.serviceName, 'Item priced service');

  // Put the item back for the remaining tests.
  await rest(`/service_options?id=eq.${state.singleId}`, {
    method: 'PATCH',
    body: { price: 30_000, name: 'Single' },
  });
});

test('a staff-created booking uses the same item pricing', async () => {
  const created = await api('/bookings', {
    token: state.deskToken,
    method: 'POST',
    key: `item-staff-${Date.now()}`,
    body: {
      customerId: state.customerProfileId,
      items: [
        { serviceId: state.serviceSlug, quantity: 1, options: [{ optionId: state.doubleId, quantity: 2 }] },
      ],
      location: address,
      scheduledStart: bookableStart(14),
      clientTotal: 0,
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  state.bookingIds.push(created.body.booking.id);
  assert.equal(created.body.booking.status, 'confirmed');
  assert.equal(created.body.booking.total, 90_000);
  const lines = await rest(`/booking_items?select=option_name,quantity,price&booking_id=eq.${created.body.booking.id}`);
  assert.deepEqual(lines.body, [{ option_name: 'Double', quantity: 2, price: 45_000 }]);
});

test('hourly and quote services are unchanged and ignore items', async () => {
  const hourly = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    key: `item-hourly-${Date.now()}`,
    body: { serviceSlug: state.hourlySlug, location: address, scheduledStart: bookableStart(15), clientTotal: 0 },
  });
  assert.equal(hourly.status, 201, JSON.stringify(hourly.body));
  state.bookingIds.push(hourly.body.booking.id);
  assert.equal(hourly.body.booking.status, 'requested');
  assert.equal(hourly.body.booking.total, 0);

  const quote = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    key: `item-quote-${Date.now()}`,
    body: { serviceSlug: state.quoteSlug, location: address, scheduledStart: bookableStart(16), clientTotal: 0 },
  });
  assert.equal(quote.status, 201, JSON.stringify(quote.body));
  state.bookingIds.push(quote.body.booking.id);
  assert.equal(quote.body.booking.status, 'requested');
  assert.equal(quote.body.booking.total, 0);

  // Options sent for a non-fixed service are ignored, not priced.
  const withOptions = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    key: `item-hourly-options-${Date.now()}`,
    body: {
      items: [{ serviceId: state.hourlySlug, quantity: 1, options: [{ optionId: state.otherOptionId, quantity: 1 }] }],
      location: address,
      scheduledStart: bookableStart(17),
      clientTotal: 0,
    },
  });
  assert.equal(withOptions.status, 201, JSON.stringify(withOptions.body));
  state.bookingIds.push(withOptions.body.booking.id);
  const lines = await rest(`/booking_items?select=option_id,option_name&booking_id=eq.${withOptions.body.booking.id}`);
  assert.equal(lines.body[0].option_id, null);
  assert.equal(lines.body[0].option_name, null);
});

test('the booking response is idempotent for the same key', async () => {
  const key = `item-idem-${Date.now()}`;
  const body = itemBookingBody([{ optionId: state.doubleId, quantity: 1 }]);
  const first = await api('/bookings', { token: state.customerToken, method: 'POST', key, body });
  assert.equal(first.status, 201, JSON.stringify(first.body));
  state.bookingIds.push(first.body.booking.id);
  const second = await api('/bookings', { token: state.customerToken, method: 'POST', key, body });
  assert.equal(second.status, 201, JSON.stringify(second.body));
  assert.deepEqual(second.body, first.body, 'replay returns the first response unchanged');
});

// --- Slice 4: receipts and guest page ------------------------------------------

test('receipt and guest page show one line per item and keep old bookings unchanged', async () => {
  const created = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    key: `item-receipt-${Date.now()}`,
    body: itemBookingBody([
      { optionId: state.singleId, quantity: 2 },
      { optionId: state.kingId, quantity: 1 },
    ]),
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const bookingId = created.body.booking.id;
  state.bookingIds.push(bookingId);

  const receipt = await api(`/bookings/${bookingId}/receipt`, { token: state.customerToken });
  assert.equal(receipt.status, 200, JSON.stringify(receipt.body));
  assert.deepEqual(
    receipt.body.receipt.lines.map((line) => ({
      label: line.label,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      amount: line.amount,
    })),
    [
      { label: 'Single', quantity: 2, unitPrice: 30_000, amount: 60_000 },
      { label: 'King', quantity: 1, unitPrice: 60_000, amount: 60_000 },
    ],
  );
  assert.equal(receipt.body.receipt.total, 120_000);

  // The plain fixed booking (created first) keeps the service name on its receipt.
  const plainLine = await rest(
    `/booking_items?select=booking_id&price=eq.80000`,
  );
  if (plainLine.body.length > 0) {
    const plainReceipt = await api(`/bookings/${plainLine.body[0].booking_id}/receipt`, {
      token: state.customerToken,
    });
    assert.equal(plainReceipt.status, 200, JSON.stringify(plainReceipt.body));
    assert.equal(plainReceipt.body.receipt.lines[0].label, 'Plain fixed service');
  }

  const link = await api(`/bookings/${bookingId}/guest-link`, {
    token: state.deskToken,
    method: 'POST',
  });
  assert.equal(link.status, 201, JSON.stringify(link.body));
  const page = await fetch(link.body.guestLink.url);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.ok(html.includes('Single'), 'guest page shows the item name');
  assert.ok(html.includes('King'), 'guest page shows every item line');
  assert.ok(html.includes('UGX 120,000'), 'guest page shows the total');
});

test('GET /bookings and /bookings/:id return the option fields on items', async () => {
  const created = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    key: `item-read-${Date.now()}`,
    body: itemBookingBody([{ optionId: state.doubleId, quantity: 1 }]),
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const bookingId = created.body.booking.id;
  state.bookingIds.push(bookingId);

  const list = await api('/bookings', { token: state.customerToken });
  assert.equal(list.status, 200, JSON.stringify(list.body));
  const row = list.body.bookings.find((booking) => booking.id === bookingId);
  assert.ok(row, 'the booking is in the list');
  const line = row.items[0];
  assert.equal(line.option_id, state.doubleId);
  assert.equal(line.option_name, 'Double');
  assert.equal(Number(line.price), 45_000);

  const one = await api(`/bookings/${bookingId}`, { token: state.customerToken });
  assert.equal(one.status, 200, JSON.stringify(one.body));
  assert.equal(one.body.booking.booking_items[0].option_name, 'Double');
  assert.equal(one.body.booking.booking_items[0].option_id, state.doubleId);
});

test('stale or unknown option is rejected cleanly', async () => {
  const unknown = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    body: itemBookingBody([{ optionId: '00000000-0000-0000-0000-000000000000', quantity: 1 }]),
  });
  assert.equal(unknown.status, 400, JSON.stringify(unknown.body));
  assert.equal(unknown.body.error.code, 'item_invalid');

  // Simulate a catalogue change after fetch: deactivate an option, then try to book it.
  const staleId = state.kingId;
  await rest(`/service_options?id=eq.${staleId}`, { method: 'PATCH', body: { active: false } });
  const stale = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    body: itemBookingBody([{ optionId: staleId, quantity: 1 }]),
  });
  assert.equal(stale.status, 400, JSON.stringify(stale.body));
  assert.equal(stale.body.error.code, 'item_invalid');
  await rest(`/service_options?id=eq.${staleId}`, { method: 'PATCH', body: { active: true } });
});

test('idempotent retry does not duplicate booking item rows', async () => {
  const key = `item-idem-${Date.now()}`;
  const body = itemBookingBody([{ optionId: state.singleId, quantity: 2 }]);
  const first = await api('/bookings', { token: state.customerToken, method: 'POST', key, body });
  assert.equal(first.status, 201, JSON.stringify(first.body));
  const bookingId = first.body.booking.id;
  state.bookingIds.push(bookingId);

  const second = await api('/bookings', { token: state.customerToken, method: 'POST', key, body });
  assert.equal(second.status, 201, JSON.stringify(second.body));
  assert.equal(second.body.booking.id, bookingId);

  const rows = await rest(`/booking_items?select=id,option_id,quantity&booking_id=eq.${bookingId}`);
  assert.equal(rows.status, 200);
  assert.equal(rows.body.length, 1, JSON.stringify(rows.body));
  assert.equal(rows.body[0].quantity, 2);
});

test('an agreed frequency value is saved in the snapshot and does not change the item total', async () => {
  const created = await api('/bookings', {
    token: state.customerToken,
    method: 'POST',
    key: `item-freq-${Date.now()}`,
    body: itemBookingBody([{ optionId: state.singleId, quantity: 2 }], {
      details: { frequency: 'twiceWeekly', cleaners: 1, hours: 2, materials: false },
      scope: { answers: {} },
    }),
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const bookingId = created.body.booking.id;
  state.bookingIds.push(bookingId);
  assert.equal(created.body.booking.total, 60_000, 'frequency does not change the item total');

  const snapshot = await rest(`/booking_form_snapshots?select=details&booking_id=eq.${bookingId}`);
  assert.equal(snapshot.status, 200, JSON.stringify(snapshot.body));
  assert.equal(snapshot.body[0].details.frequency, 'twiceWeekly');
});
