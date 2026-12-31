// Gabfix API — the single Hono entry point for the client app (D1).
//
// Deploy: supabase functions deploy api
// Local:  supabase functions serve api --env-file supabase/.env.local
// Base URL: <project>/functions/v1/api
//
// RLS is the permission layer. Reads use the caller's JWT; the few writes that
// span tables (booking + items + snapshot) use the service role and re-check
// ownership before writing.

import { Hono, type Context } from 'npm:hono@4';
import { HTTPException } from 'npm:hono@4/http-exception';
import { cors } from 'npm:hono@4/cors';
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import customerPhoneRoutes from './customer-phone.ts';

import { getPaymentGateway, type GatewayEvent } from './payment-gateway.ts';
import { initiateRefund, pawaPayConfig, refundState } from './pawapay.ts';
import { guestPageHtml, loadGuestPayload, resolveGuestToken, type GuestPayload } from './guest.ts';
import { visibleFields, needsQuote, invalidPick, hourlyChoice, technicianCount, type Schema, type Answers } from './booking-rules.ts';
import { registerStaffRoutes } from './staff-access.ts';
import { clientIp, throttle } from './staff-access.ts';
import { debugAllowed, defaultOtpCode, deliverCode, smsHttpError, sendNotice } from './sms.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const readKeys = (name: string): Record<string, string> => {
  try {
    return JSON.parse(Deno.env.get(name) ?? '{}');
  } catch {
    return {};
  }
};
const ANON_KEY =
  readKeys('SUPABASE_PUBLISHABLE_KEYS').default ?? Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const SERVICE_KEY =
  readKeys('SUPABASE_SECRET_KEYS').default ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

if (!SUPABASE_URL || !ANON_KEY || !SERVICE_KEY) {
  console.error('[api] SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are required');
}

const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

type Profile = {
  id: string;
  full_name: string;
  phone: string | null;
  role: string;
  status: string;
};

type Session = {
  db: SupabaseClient;
  profile: Profile;
  userId: string;
};

// The edge runtime forwards the function name as a path prefix, so the app sees
// "/api/health" while the public URL is "/functions/v1/api/health".
const app = new Hono().basePath('/api');

app.use('*', cors({
  origin: '*',
  allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  allowHeaders: [
    'Authorization',
    'Content-Type',
    'Idempotency-Key',
    'apikey',
    'x-client-info',
    'x-gabfix-signature',
    'x-gabfix-timestamp',
    // W7: the app names its device on every call so a signed-out phone is refused.
    'x-device-id',
    'x-device-platform',
  ],
}));

function fail(c: Context, status: number, code: string, message: string) {
  return c.json({ error: { code, message } }, status as 400);
}

async function session(c: Context, options: { allowRevokedDevice?: boolean } = {}): Promise<Session> {
  const header = c.req.header('Authorization') ?? '';
  const token = header.replace(/^Bearer\s+/i, '').trim();
  if (!token) throw new HTTPException(401, { message: 'Sign in to continue.', cause: 'unauthorized' });

  const db = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) throw new HTTPException(401, { message: 'Your session has expired.', cause: 'unauthorized' });

  const { data: profile, error: profileError } = await db
    .from('profiles')
    .select('id, full_name, phone, phone_verified_at, role, status')
    .eq('auth_user_id', data.user.id)
    .maybeSingle();

  if (profileError) throw new HTTPException(500, { message: profileError.message, cause: 'profile_read' });
  if (!profile) throw new HTTPException(403, { message: 'No Gabfix profile is linked to this account.', cause: 'no_profile' });
  if (profile.status !== 'active') throw new HTTPException(403, { message: 'This account is deactivated.', cause: 'deactivated' });

  // "Sign out this device" has to mean something: the app sends its device id, and a
  // revoked device is refused on its next call even though its token is still valid.
  const deviceId = (c.req.header('X-Device-Id') ?? '').trim();
  if (deviceId && !options.allowRevokedDevice) {
    const { data: revoked, error: revokedError } = await admin.rpc('device_session_revoked', {
      p_user: profile.id,
      p_device_id: deviceId,
    });
    if (revokedError) {
      throw new HTTPException(500, { message: revokedError.message, cause: 'device_session_read' });
    }
    if (revoked) {
      throw new HTTPException(401, {
        message: 'This device was signed out. Sign in again to continue.',
        cause: 'session_revoked',
      });
    }
  }

  return { db, profile: profile as Profile, userId: data.user.id };
}

/** Reads the session when a bearer token is present; public reads stay public. */
async function optionalSession(c: Context): Promise<Session | null> {
  if (!(c.req.header('Authorization') ?? '').trim()) return null;
  try {
    return await session(c);
  } catch (error) {
    if (error instanceof HTTPException) return null;
    throw error;
  }
}

type PromoScope = {
  scope: string | null;
  service_category: string | null;
  service_slugs: string[] | null;
};

async function serviceCategorySlug(serviceSlug: string): Promise<string | null> {
  const { data } = await admin.from('services').select('category_id').eq('slug', serviceSlug).maybeSingle();
  if (!data?.category_id) return null;
  const { data: category } = await admin.from('categories').select('slug').eq('id', data.category_id).maybeSingle();
  return category?.slug ?? null;
}

/** Mirrors the scope branch in the `promo_apply` RPC. */
async function promoScopeMatches(promo: PromoScope, serviceSlug: string): Promise<boolean> {
  if (!promo.scope || promo.scope === 'all') return true;
  if (promo.scope === 'services') return (promo.service_slugs ?? []).includes(serviceSlug);
  if (promo.scope === 'category') {
    const category = await serviceCategorySlug(serviceSlug);
    return !!category && category === promo.service_category;
  }
  return false;
}

const money = (value: unknown) => Number(value ?? 0);

const KAMPALA_OFFSET_MS = 3 * 60 * 60 * 1000;
// Bookable start times run hourly through the whole day: 00:00 to 23:00.
// A booking is no longer tied to any technician's roster or existing jobs;
// dispatch assigns a crew after the customer books.
const BOOKING_FIRST_HOUR = 0;
const BOOKING_LAST_HOUR = 23;

const kampalaDateISO = (date: Date) =>
  new Date(date.getTime() + KAMPALA_OFFSET_MS).toISOString().slice(0, 10);

type BookableService = {
  id: string;
  category_id: string;
  duration_minutes: number | null;
  booking_mode?: string | null;
  express_percent?: number | null;
};

type ShowIf = { fieldId: string; op: 'eq'|'neq'|'in'|'gt'|'lt'|'truthy'; value?: unknown };

type FormFieldDef = {
  id?: string;
  type?: string;
  label?: string;
  required?: boolean;
  min?: number;
  max?: number;
  options?: { id?: string; price?: number }[];
  showIf?: ShowIf;
};

type FormDefinition = {
  id: string;
  version: number;
  is_current?: boolean;
  is_default?: boolean;
  service_id?: string;
  category_id?: string;
  schema: {
    sections?: { fields?: FormFieldDef[] }[];
  } | null;
};

const formFields = (form: FormDefinition): FormFieldDef[] =>
  (form.schema?.sections ?? []).flatMap((section) => section.fields ?? []);

const isBlank = (value: unknown) =>
  value === undefined ||
  value === null ||
  value === '' ||
  (Array.isArray(value) && value.length === 0);

/** Server-side mirror of the client's form engine for the stored definition. */
const answerOf = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as { value?: unknown }).value : v);


/** Price from the chosen option of a choose-one field; the first priced choice wins. */
function optionPriceOverride(form: FormDefinition, answers: Record<string, unknown>): number | undefined {
  for (const field of visibleFields((form.schema ?? {}) as Schema, answers as Answers) as unknown as FormFieldDef[]) {
    if (field.type !== 'select' || !field.id) continue;
    const chosen = answers[field.id];
    if (typeof chosen !== 'string') continue;
    const option = (field.options ?? []).find((candidate) => candidate.id === chosen);
    if (
      option &&
      typeof option.price === 'number' &&
      Number.isFinite(option.price) &&
      option.price >= 0
    ) {
      return option.price;
    }
  }
  return undefined;
}

/** Sum of prices on chosen choose-many options; adds to the final price. */
function multiselectPrice(form: FormDefinition, answers: Record<string, unknown>): number {
  let total = 0;
  for (const field of visibleFields((form.schema ?? {}) as Schema, answers as Answers) as unknown as FormFieldDef[]) {
    if (field.type !== 'multiselect' || !field.id) continue;
    const chosen = answers[field.id];
    if (!Array.isArray(chosen)) continue;
    for (const option of field.options ?? []) {
      if (
        typeof option.id === 'string' &&
        chosen.includes(option.id) &&
        typeof option.price === 'number' &&
        Number.isFinite(option.price) &&
        option.price >= 0
      ) {
        total += option.price;
      }
    }
  }
  return total;
}

function formAnswerError(form: FormDefinition, answers: Record<string, unknown>): string | null {
  const fields = formFields(form);
  const allowed = new Set(fields.map((field) => field.id).filter(Boolean));
  const unknown = Object.keys(answers).find((key) => !allowed.has(key));
  if (unknown) return `Unknown form field: ${unknown}.`;

  // Visibility is evaluated in schema order, like the client.
  const visible = visibleFields((form.schema ?? {}) as Schema, answers as Answers) as unknown as FormFieldDef[];
  const visibleIds = new Set(visible.map((f) => f.id).filter(Boolean));

  // A field filled with spaces is still empty: the customer typed nothing.
  const isBlankAnswer = (value: unknown) =>
    isBlank(value) || (typeof value === 'string' && value.trim() === '');

  for (const field of visible) {
    // Items live in booking.items and frequency lives in booking.details, not in
    // form answers; the client never writes an answer for these field types.
    if (
      !field.id ||
      field.type === 'media-slot' ||
      field.type === 'priced_item_selector' ||
      field.type === 'frequency'
    ) continue;
    const value = answers[field.id];
    if (isBlankAnswer(value)) {
      if (field.required) return `${field.label ?? field.id} is required.`;
      continue;
    }

    if (field.type === 'select') {
      const optionIds = (field.options ?? []).map((option) => option.id);
      if (typeof value !== 'string' || !optionIds.includes(value)) {
        return `Choose a listed option for ${field.label ?? field.id}.`;
      }
    }

    if (field.type === 'multiselect') {
      if (!Array.isArray(value)) return `Choose at least one option for ${field.label ?? field.id}.`;
      const optionIds = (field.options ?? []).map((option) => option.id);
      if (value.some((entry) => typeof entry !== 'string' || !optionIds.includes(entry))) {
        return `Choose only listed options for ${field.label ?? field.id}.`;
      }
    }

    if (field.type === 'number' || field.type === 'counter' || field.type === 'measurement') {
      const measured =
        field.type === 'measurement' && value && typeof value === 'object' && !Array.isArray(value)
          ? (value as { value?: unknown }).value
          : value;
      const numeric = typeof measured === 'number' ? measured : Number(measured);
      if (!Number.isFinite(numeric)) return `${field.label ?? field.id} needs a number.`;
      if (field.min !== undefined && numeric < field.min) {
        return `${field.label ?? field.id} must be at least ${field.min}.`;
      }
      if (field.max !== undefined && numeric > field.max) {
        return `${field.label ?? field.id} must be at most ${field.max}.`;
      }
    }
  }

  return null;
}

// Booking media limits mirror the `booking-media` bucket and the client's
// scope screen. The bucket enforces size/mime; these checks also reject an
// 11th item, an oversized video or a bad duration before a row is written.
const MEDIA_BUCKET = 'booking-media';
const MAX_MEDIA_ITEMS = 10;
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const MAX_VIDEO_BYTES = 25 * 1024 * 1024;
const MAX_VIDEO_MS = 30_000;
const MEDIA_URL_TTL_SECONDS = 2 * 60 * 60;

const MEDIA_MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
};

type MediaInput = {
  clientId?: unknown;
  kind?: unknown;
  mimeType?: unknown;
  bytes?: unknown;
  sizeBytes?: unknown;
  durationMs?: unknown;
  width?: unknown;
  height?: unknown;
};

const mediaExt = (mime: string) => MEDIA_MIME_EXT[mime] ?? null;

function mediaInputError(items: MediaInput[]): string | null {
  if (items.length > MAX_MEDIA_ITEMS) {
    return `Add at most ${MAX_MEDIA_ITEMS} photos or videos.`;
  }
  for (const item of items) {
    const kind = item.kind;
    if (kind !== 'image' && kind !== 'video') return 'Each attachment must be a photo or a video.';
    const mime = typeof item.mimeType === 'string' ? item.mimeType : '';
    if (!mediaExt(mime)) return 'That file type is not supported.';
    if (kind === 'image' && !mime.startsWith('image/')) return 'That file is not a photo.';
    if (kind === 'video' && !mime.startsWith('video/')) return 'That file is not a video.';

    const bytes = Number(item.bytes ?? item.sizeBytes ?? 0);
    if (!Number.isFinite(bytes) || bytes <= 0) return 'We could not read the file size.';
    const limit = kind === 'video' ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
    if (bytes > limit) return `${kind === 'video' ? 'Videos' : 'Photos'} must be 25 MB or smaller.`;

    if (kind === 'video') {
      // Some pickers cannot report a duration for library clips; the byte limit
      // still guards those. Enforce the 30-second rule whenever it is reported.
      const duration = Number(item.durationMs ?? 0);
      if (Number.isFinite(duration) && duration > MAX_VIDEO_MS) {
        return 'Videos must be 30 seconds or shorter.';
      }
    }
  }
  return null;
}

// The local edge runtime sees Supabase as `kong:8000`, which a phone cannot
// reach. `STORAGE_PUBLIC_URL` overrides the storage origin (set it to the LAN
// address when testing on a device); the local default is the public stack URL.
const STORAGE_PUBLIC_BASE = Deno.env.get('STORAGE_PUBLIC_URL') ??
  (SUPABASE_URL.includes('//kong:') ? 'http://127.0.0.1:54321' : SUPABASE_URL);

const absoluteStorageUrl = (url: string) =>
  url.startsWith('http')
    ? url.replace(/^https?:\/\/kong(:\d+)?/, STORAGE_PUBLIC_BASE)
    : `${STORAGE_PUBLIC_BASE.replace(/\/$/, '')}${url}`;

/** Admin catalogue uploads land in the public `service-icons` bucket as object paths. */
const CATALOGUE_IMAGE_BUCKET = 'service-icons';

/**
 * `services.image_path` / `categories.image_path` hold a bucket object path
 * (`service/<slug>-<timestamp>.jpg`); older rows may hold a full URL. Customers
 * need a loadable URL, so a path is expanded to the bucket's public URL here —
 * returning the bare path made every uploaded photo silently fall back to the
 * bundled placeholder in the app.
 */
const publicBucketUrl = (bucket: string, path: string | null | undefined): string | undefined => {
  if (!path) return undefined;
  if (/^https?:\/\//i.test(path)) return path;
  return `${STORAGE_PUBLIC_BASE.replace(/\/$/, '')}/storage/v1/object/public/${bucket}/${path.replace(/^\/+/, '')}`;
};

const catalogueImageUrl = (path: string | null | undefined): string | undefined =>
  publicBucketUrl(CATALOGUE_IMAGE_BUCKET, path);

/** `technician_profiles.photo_path` holds a path in the public roster bucket. */
const TECHNICIAN_PHOTO_BUCKET = 'technician-photos';

/** Creates metadata rows and returns one pre-signed upload URL per item. */
async function createMediaTargets(
  bookingId: string,
  userId: string,
  items: MediaInput[],
): Promise<{ uploads: Record<string, unknown>[]; error?: string }> {
  const rows = items.map((item) => {
    const mime = String(item.mimeType);
    const id = crypto.randomUUID();
    const bytes = Number(item.bytes ?? item.sizeBytes ?? 0);
    const clientId = typeof item.clientId === 'string' && item.clientId ? item.clientId : id;
    return {
      id,
      clientId,
      mime,
      row: {
        id,
        booking_id: bookingId,
        client_id: clientId,
        storage_path: `${bookingId}/${id}.${mediaExt(mime)}`,
        kind: item.kind as string,
        mime_type: mime,
        bytes,
        duration_ms: item.kind === 'video' ? Math.round(Number(item.durationMs ?? 0)) : null,
        width: Number.isFinite(Number(item.width)) ? Math.round(Number(item.width)) : null,
        height: Number.isFinite(Number(item.height)) ? Math.round(Number(item.height)) : null,
        status: 'pending',
        created_by: userId,
      },
    };
  });

  const { error: insertError } = await admin.from('booking_media').insert(rows.map((row) => row.row));
  if (insertError) return { uploads: [], error: insertError.message };

  const uploads: Record<string, unknown>[] = [];
  const cleanup = async () => {
    await admin.from('booking_media').delete().in('id', rows.map((row) => row.id));
  };

  for (const entry of rows) {
    const { data, error } = await admin.storage
      .from(MEDIA_BUCKET)
      .createSignedUploadUrl(entry.row.storage_path);
    if (error || !data) {
      await cleanup();
      return { uploads: [], error: error?.message ?? 'Could not create an upload link.' };
    }
    uploads.push({
      clientId: entry.clientId,
      mediaId: entry.id,
      uploadUrl: absoluteStorageUrl(data.signedUrl),
      headers: { 'content-type': entry.mime, 'x-upsert': 'false' },
      expiresAtISO: new Date(Date.now() + MEDIA_URL_TTL_SECONDS * 1000).toISOString(),
    });
  }

  return { uploads };
}

/** Session + booking ownership/access check shared by the media routes. */
async function mediaBookingAccess(c: Context, bookingId: string) {
  const { profile } = await session(c);
  // The app passes the reference it shows; the desk passes the UUID.
  const booking = await bookingByReferenceOrId(bookingId);
  const isDesk = ['admin', 'manager', 'customer_relations'].includes(profile.role);
  if (!booking || (booking.customer_id !== profile.id && !isDesk)) {
    throw new HTTPException(404, { message: 'That booking was not found.', cause: 'not_found' });
  }
  return { profile, booking };
}

app.get('/health', (c) => c.json({ ok: true, service: 'gabfix-api' }));

app.get('/me', async (c) => {
  const { profile } = await session(c);
  return c.json({
    profile: {
      ...profile,
      phoneVerified: Boolean(profile.phone_verified_at),
      phoneVerifyRequired: phoneVerifyRequired(profile),
    },
  });
});

// Auth -----------------------------------------------------------------------
// Supabase Auth owns credentials and sessions; these routes normalise the
// client's phone/email contract and answer in the shape src/lib/api/auth.ts uses.

const anonAuth = () =>
  createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

const PROFILE_COLUMNS = 'id, full_name, phone, phone_verified_at, role, status, auth_user_id, created_at';

type GoTrueIdentity = { provider: string; created_at: string };
type GoTrueUser = { id: string; email?: string | null; identities?: GoTrueIdentity[] };

type AuthProfile = {
  id: string;
  full_name: string;
  phone: string | null;
  phone_verified_at?: string | null;
  role: string;
  status: string;
  auth_user_id: string;
  created_at?: string;
};

/**
 * D7/D12: a customer with no verified number cannot spend money yet. The app gate
 * lives in the client; this one cannot be bypassed.
 *   PHONE_VERIFY_ENFORCE = off | soft | hard
 *   PHONE_VERIFY_GRACE_UNTIL = ISO date; accounts created before it are gated in
 *   `soft` mode only once that date has passed.
 */
const enforcementMode = (): string =>
  (Deno.env.get('PHONE_VERIFY_ENFORCE') ?? 'off').trim().toLowerCase();

const phoneVerifyRequired = (profile: {
  role: string;
  phone_verified_at?: string | null;
}): boolean => {
  if (profile.role !== 'customer') return false;
  if (profile.phone_verified_at) return false;
  const mode = enforcementMode();
  if (mode === 'hard') return true;
  if (mode !== 'soft') return false;
  const graceUntil = Date.parse(Deno.env.get('PHONE_VERIFY_GRACE_UNTIL') ?? '');
  if (!Number.isFinite(graceUntil)) return true;
  return Date.now() >= graceUntil;
};

/** 403 for cost-bearing routes once enforcement is on. `null` when allowed. */
const phoneGate = (
  c: Context,
  profile: { role: string; phone_verified_at?: string | null },
) =>
  phoneVerifyRequired(profile)
    ? fail(c, 403, 'phone_verification_required', 'Verify your phone number to continue.')
    : null;

/** Accepts 07XXXXXXXX, 7XXXXXXXX or +2567XXXXXXXX and returns 07XXXXXXXX. */
const normalizePhone = (value: unknown) => {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (/^2567\d{8}$/.test(digits)) return `0${digits.slice(3)}`;
  if (/^7\d{8}$/.test(digits)) return `0${digits}`;
  return /^07\d{8}$/.test(digits) ? digits : '';
};

const OTP_TTL_MINUTES = 10;
const OTP_MAX_ATTEMPTS = 5;
const OTP_RESEND_SECONDS = 60;
// 4 digits, as the app has always shown. Five tries per code, ten minutes, and the
// per-number/per-profile throttles are what keep guessing impractical.
const OTP_CODE_LENGTH = 4;
const OTP_PEPPER = Deno.env.get('OTP_PEPPER') ?? SERVICE_KEY;
if (!Deno.env.get('OTP_PEPPER')) {
  console.warn('[api] OTP_PEPPER is not set; falling back to the service role key');
}
// Debug/echo is allowed only when Zavu is not configured AND (local stack OR OTP_DEBUG=true).
// Configuring Zavu keys turns debug off everywhere.
const OTP_DEBUG_RESPONSE = debugAllowed();
// Exists only in debug mode; production never accepts a default code.
const OTP_DEFAULT_CODE = defaultOtpCode(OTP_CODE_LENGTH);

/** What a code was issued for. A code never works outside its purpose. */
export type OtpPurpose = 'login' | 'verify_phone' | 'change_phone_proof' | 'recover';

const sha256Hex = async (value: string) => {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
};

const otpHash = (purpose: OtpPurpose, phone: string, code: string) =>
  sha256Hex(`${OTP_PEPPER}:${purpose}:${phone}:${code}`);

/** Password-reset and number-change tickets: only the hash is ever stored. */
const tokenHash = (raw: string) => sha256Hex(`${OTP_PEPPER}:ticket:${raw}`);

/** Audit trail for verified-number events. Never stores a full number. */
const recordPhoneEvent = async (
  profileId: string,
  event: 'verified' | 'changed' | 'cleared' | 'recovery_requested' | 'recovery_completed',
  phone: string | null,
): Promise<void> => {
  const { error } = await admin.from('phone_events').insert({
    profile_id: profileId,
    event,
    phone_last4: phone ? phone.slice(-4) : null,
  });
  if (error) console.error('[api] phone event failed', error.message);
};

async function authProfile(authUserId: string): Promise<AuthProfile | null> {
  const { data } = await admin
    .from('profiles')
    .select(PROFILE_COLUMNS)
    .eq('auth_user_id', authUserId)
    .maybeSingle();
  return (data as AuthProfile | null) ?? null;
}

/**
 * Best-effort sign-in trail (W7). The app sends its device id with the sign-in request, so
 * the activity screen can show real sign-ins instead of only what the phone remembered.
 * A failed insert never fails a sign-in that already worked.
 */
async function recordSignIn(profileId: string, c: Context): Promise<void> {
  const deviceId = (c.req.header('X-Device-Id') ?? '').trim();
  if (!deviceId) return;
  const platform = (c.req.header('X-Device-Platform') ?? '').trim();
  const { error } = await admin.from('login_events').insert({
    user_id: profileId,
    device_id: deviceId.slice(0, 128),
    platform: ['android', 'ios', 'web'].includes(platform) ? platform : null,
    kind: 'sign-in',
  });
  if (error) console.error('[api] sign-in event failed', error.message);
}

function authSession(
  session: { access_token: string; refresh_token: string; user: { email?: string | null } },
  profile: AuthProfile,
) {
  const phoneVerified = Boolean(profile.phone_verified_at);
  // A phone-only sign-up gets an internal Auth address built from the number. It
  // is not an inbox, so the app must not show it as the customer's email.
  const rawEmail = session.user.email ?? '';
  const email = rawEmail && !rawEmail.endsWith('@phone.gabfix.ug') ? rawEmail : undefined;
  return {
    accessToken: session.access_token,
    refreshToken: session.refresh_token,
    user: {
      id: profile.id,
      name: profile.full_name,
      phone: profile.phone ?? undefined,
      phoneVerified,
      email,
    },
    // Every sign-in route reports this, not just Google, so the app knows it must
    // send the user to the verify screen.
    needsPhone: !phoneVerified,
  };
}

app.post('/auth/login', async (c) => {
  const body = (await c.req.json().catch(() => null)) as
    | { identifier?: unknown; password?: unknown }
    | null;
  const identifier = typeof body?.identifier === 'string' ? body.identifier.trim() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!identifier || !password) {
    return fail(c, 400, 'missing_credentials', 'Enter your phone or email and password.');
  }

  const credentialsError = () =>
    fail(c, 401, 'invalid_credentials', 'That phone or email and password do not match.');

  let email = identifier.includes('@') ? identifier.toLowerCase() : '';
  // A verified number belongs to exactly one account. Unverified claims can be
  // duplicated, so each candidate is tried and the password decides.
  const candidates: string[] = [];
  if (!email) {
    const phone = normalizePhone(identifier);
    if (!phone) return credentialsError();
    const { data: verifiedHolder } = await admin
      .from('profiles')
      .select('auth_user_id')
      .eq('phone', phone)
      .not('phone_verified_at', 'is', null)
      .maybeSingle();
    const owners = verifiedHolder
      ? [verifiedHolder]
      : ((await admin
          .from('profiles')
          .select('auth_user_id')
          .eq('phone', phone)
          .limit(3)).data ?? []);
    if (!owners.length) return credentialsError();
    for (const owner of owners) {
      const { data: authUser } = await admin.auth.admin.getUserById(owner.auth_user_id);
      const candidate = authUser.user?.email ?? '';
      if (candidate) candidates.push(candidate);
    }
    if (!candidates.length) return credentialsError();
  } else {
    candidates.push(email);
  }

  let signedIn: {
    session: { access_token: string; refresh_token: string; user: { email?: string | null } };
    user: { id: string };
  } | null = null;
  for (const candidate of candidates) {
    const { data: attempt, error } = await anonAuth().auth.signInWithPassword({
      email: candidate,
      password,
    });
    void error;
    if (attempt?.session && attempt.user) {
      signedIn = attempt as never;
      break;
    }
  }
  if (!signedIn) return credentialsError();

  const profile = await authProfile(signedIn.user.id);
  if (!profile) {
    return fail(c, 403, 'no_profile', 'No Gabfix profile is linked to this account.');
  }
  if (profile.status !== 'active') return fail(c, 403, 'deactivated', 'This account is deactivated.');
  if (profile.role !== 'customer') {
    return fail(c, 403, 'staff_sign_in', 'Staff sign in through this path is disabled. Use the staff flow.');
  }
  await recordSignIn(profile.id, c);
  return c.json(authSession(signedIn.session, profile));
});

/**
 * Google sign-in. The app runs Google's OAuth flow and sends the ID token here;
 * Supabase verifies it against the Google client IDs configured for the project
 * (Auth → Providers → Google → Authorized Client IDs). The new-user trigger in
 * `20261123120000_portal_core.sql` creates the customer profile on first sign-in,
 * so the app needs no Supabase key and no Google secret.
 */
app.post('/auth/google/exchange', async (c) => {
  const body = (await c.req.json().catch(() => null)) as { code?: unknown; codeVerifier?: unknown } | null;
  const code = typeof body?.code === 'string' ? body.code.trim() : '';
  const verifier = typeof body?.codeVerifier === 'string' ? body.codeVerifier : '';
  if (!code || code.length > 512 || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) {
    return fail(c, 400, 'invalid_google_request', 'Google sign-in could not be completed. Try again.');
  }

  // Server-side PKCE exchange with Supabase Auth.
  const response = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=pkce`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: ANON_KEY },
    body: JSON.stringify({ auth_code: code, code_verifier: verifier }),
  });
  if (!response.ok) {
    return fail(c, 400, 'google_exchange_failed', 'That Google sign-in expired. Please try again.');
  }
  const tokens = (await response.json()) as {
    access_token: string;
    refresh_token: string;
    user: GoTrueUser;
  };

  const revoke = async () => {
    try {
      await admin.auth.admin.signOut(tokens.access_token);
    } catch {
      // The token is discarded either way.
    }
  };

  const profile = await authProfile(tokens.user.id);
  if (!profile) {
    await revoke();
    return fail(c, 403, 'no_profile', 'No Gabfix profile is linked to this account.');
  }
  if (profile.status !== 'active') {
    await revoke();
    return fail(c, 403, 'deactivated', 'This account is deactivated.');
  }
  if (profile.role !== 'customer') {
    await revoke();
    return fail(c, 403, 'staff_sign_in', 'Staff sign in through this path is disabled. Use the staff flow.');
  }

  // S1: refuse a Google sign-in that was just linked into a pre-existing password account.
  const identities = tokens.user.identities ?? [];
  const google = identities.find((i) => i.provider === 'google');
  const password = identities.find((i) => i.provider === 'email');
  if (google && password) {
    const googleAt = Date.parse(google.created_at);
    const justLinked = Date.now() - googleAt < 120_000;
    const passwordIsOlder = Date.parse(password.created_at) < googleAt - 60_000;
    if (justLinked && passwordIsOlder) {
      await admin.rpc('google_unlink_identity', { p_user_id: tokens.user.id });
      await revoke();
      return fail(
        c,
        409,
        'account_exists_password',
        'That email already has a Gabfix account. Sign in with your password or an SMS code instead.',
      );
    }
  }

  await recordSignIn(profile.id, c);
  return c.json({
    ...authSession(
      { access_token: tokens.access_token, refresh_token: tokens.refresh_token, user: { email: tokens.user.email } },
      profile,
    ),
    needsPhone: !profile.phone_verified_at,
    hasPassword: identities.some((i) => i.provider === 'email'),
  });
});

// Legacy endpoint kept for backward compat; new clients should use /auth/google/exchange.
app.post('/auth/google', async (c) => {
  const body = (await c.req.json().catch(() => null)) as { idToken?: unknown } | null;
  const idToken = typeof body?.idToken === 'string' ? body.idToken.trim() : '';
  if (!idToken) {
    return fail(c, 400, 'missing_token', 'Google did not return a sign-in token. Try again.');
  }

  const { data, error } = await anonAuth().auth.signInWithIdToken({
    provider: 'google',
    token: idToken,
  });
  if (error || !data.session) {
    return fail(
      c,
      401,
      'google_sign_in',
      'That Google account could not be confirmed. Try again.',
    );
  }

  const profile = await authProfile(data.session.user.id);
  if (!profile) {
    return fail(c, 403, 'no_profile', 'No Gabfix profile is linked to that Google account.');
  }
  if (profile.status !== 'active') return fail(c, 403, 'deactivated', 'This account is deactivated.');
  if (profile.role !== 'customer') {
    return fail(c, 403, 'staff_sign_in', 'Staff sign in through this path is disabled. Use the staff flow.');
  }
  await recordSignIn(profile.id, c);
  return c.json(authSession(data.session, profile));
});

app.post('/auth/register', async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  const phone = normalizePhone(body?.phone);
  const password = typeof body?.password === 'string' ? body.password : '';
  const suppliedEmail = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';

  if (!name || !phone || !password) {
    return fail(c, 400, 'invalid_registration', 'Name, phone and password are required.');
  }
  if (!phone) return fail(c, 400, 'invalid_phone', 'Use a 10-digit number starting with 07.');
  if (password.length < 8) {
    return fail(c, 400, 'weak_password', 'Use a password with at least 8 characters.');
  }

  // One active account per number. Signing up again with a second email used to create a
  // second profile, which then hid the bookings made under the first login.
  const { data: phoneOwner } = await admin
    .from('profiles')
    .select('id, status')
    .eq('phone', phone)
    .eq('status', 'active')
    .limit(1)
    .maybeSingle();
  if (phoneOwner) {
    return fail(
      c,
      409,
      'account_exists',
      'An account already uses that number. Sign in with it instead, or contact support to recover access.',
    );
  }

  // Phone-first accounts still need an Auth email; login resolves it by phone.
  const email = suppliedEmail.includes('@') ? suppliedEmail : `${phone}@phone.gabfix.ug`;
  const { error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: name, phone },
  });
  if (error) {
    if (/already|exists|registered|duplicate|saving new user/i.test(error.message)) {
      return fail(c, 409, 'account_exists', 'An account already uses that number or email.');
    }
    return fail(c, 400, 'registration_failed', 'We could not create that account. Check the details and try again.');
  }

  return c.json({ ok: true }, 201);
});

app.post('/auth/otp/request', async (c) => {
  const body = (await c.req.json().catch(() => null)) as { phone?: unknown } | null;
  const phone = normalizePhone(body?.phone);
  if (!phone) return fail(c, 400, 'invalid_phone', 'Use a 10-digit number starting with 07.');

  // Limits come BEFORE anything is stored or sent.
  try {
    await throttle(admin, 'otp-req-ip', clientIp(c), 20, 60); // 20 requests per IP per hour
    await throttle(admin, 'otp-req-phone', phone, 10, 24 * 60); // 10 per number per day
  } catch (error) {
    if (error instanceof HTTPException && error.status === 429) return fail(c, 429, 'too_many_attempts', 'Too many tries. Wait a little and try again.');
    throw error;
  }

  // Only an account with a *verified* customer number gets a text. Anything else
  // gets the same reply, so the route never reveals which numbers hold accounts.
  const { data: profile } = await admin
    .from('profiles')
    .select('id, full_name, role, phone_verified_at')
    .eq('phone', phone)
    .eq('status', 'active')
    .not('phone_verified_at', 'is', null)
    .maybeSingle();
  const recipient = profile?.role === 'customer' ? profile : null;
  // Only verified customer accounts receive a login code. Staff numbers,
  // unverified numbers and unknown numbers all get the same neutral reply,
  // even in debug mode, so the route never issues or leaks a code for them.
  if (!recipient) {
    return c.json({ ok: true, otpLength: OTP_CODE_LENGTH, resendAfterSeconds: OTP_RESEND_SECONDS });
  }

  const since = new Date(Date.now() - OTP_RESEND_SECONDS * 1000).toISOString();
  const { data: recent } = await admin
    .from('phone_otp_codes')
    .select('id')
    .eq('phone', phone)
    .eq('purpose', 'login')
    .is('consumed_at', null)
    .gte('created_at', since)
    .limit(1)
    .maybeSingle();
  if (recent) {
    return fail(c, 429, 'otp_throttled', 'Wait a moment before asking for another code.');
  }

  // Retire older unconsumed login codes so only the newest one is live.
  await admin
    .from('phone_otp_codes')
    .update({ consumed_at: new Date().toISOString() })
    .eq('phone', phone)
    .eq('purpose', 'login')
    .is('consumed_at', null);

  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 10 ** OTP_CODE_LENGTH).padStart(
    OTP_CODE_LENGTH,
    '0',
  );
  const { data: row, error } = await admin
    .from('phone_otp_codes')
    .insert({
      phone,
      purpose: 'login',
      profile_id: recipient?.id ?? null,
      code_hash: await otpHash('login', phone, code),
      expires_at: new Date(Date.now() + OTP_TTL_MINUTES * 60_000).toISOString(),
    })
    .select('id')
    .single();
  if (error || !row) throw new HTTPException(500, { message: error?.message ?? 'otp_insert', cause: 'otp_insert' });

  const payload = { ok: true, otpLength: OTP_CODE_LENGTH, resendAfterSeconds: OTP_RESEND_SECONDS };
  if (OTP_DEBUG_RESPONSE) return c.json({ ...payload, debugCode: code });

  try {
    await deliverCode(admin, { phone, name: recipient?.full_name ?? 'there', code, purpose: 'customer_otp' });
  } catch (error) {
    await admin.from('phone_otp_codes').delete().eq('id', row.id);
    throw smsHttpError(error);
  }
  return c.json(payload);
});

app.post('/auth/otp/verify', async (c) => {
  const body = (await c.req.json().catch(() => null)) as
    | { phone?: unknown; code?: unknown }
    | null;
  const phone = normalizePhone(body?.phone);
  const code = String(body?.code ?? '').replace(/\D/g, '');
  if (!phone || code.length !== OTP_CODE_LENGTH) {
    return fail(c, 400, 'invalid_code', "That code isn't right. Check the SMS and try again.");
  }

  const { data: row } = await admin
    .from('phone_otp_codes')
    .select('id, code_hash, attempts, expires_at')
    .eq('phone', phone)
    .eq('purpose', 'login')
    .is('consumed_at', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!row) {
    return fail(c, 400, 'invalid_code', "That code isn't right. Check the SMS and try again.");
  }
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await admin.from('phone_otp_codes').update({ consumed_at: new Date().toISOString() }).eq('id', row.id);
    return fail(c, 400, 'code_expired', 'That code has expired. Ask for a new one.');
  }
  if (row.attempts >= OTP_MAX_ATTEMPTS) {
    return fail(c, 429, 'too_many_attempts', 'Too many tries. Ask for a new code.');
  }

  const matchesDefault = OTP_DEFAULT_CODE.length === OTP_CODE_LENGTH && code === OTP_DEFAULT_CODE;
  if (!matchesDefault && (await otpHash('login', phone, code)) !== row.code_hash) {
    await admin
      .from('phone_otp_codes')
      .update({ attempts: row.attempts + 1 })
      .eq('id', row.id);
    return fail(c, 400, 'invalid_code', "That code isn't right. Check the SMS and try again.");
  }

  await admin
    .from('phone_otp_codes')
    .update({ consumed_at: new Date().toISOString() })
    .eq('id', row.id);

  const { data: profile } = await admin
    .from('profiles')
    .select(PROFILE_COLUMNS)
    .eq('phone', phone)
    .not('phone_verified_at', 'is', null)
    .maybeSingle();
  if (!profile) {
    return fail(c, 404, 'account_not_found', 'No account uses that number yet. Create one first.');
  }
  if (profile.status !== 'active') return fail(c, 403, 'deactivated', 'This account is deactivated.');

  const { data: authUser } = await admin.auth.admin.getUserById(profile.auth_user_id);
  const email = authUser.user?.email;
  if (!email) return fail(c, 403, 'no_profile', 'No sign-in email is linked to this account.');

  const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: 'magiclink', email });
  const tokenHash = link?.properties?.hashed_token;
  if (linkError || !tokenHash) {
    throw new HTTPException(500, {
      message: linkError?.message ?? 'Could not create a session.',
      cause: 'otp_session',
    });
  }

  const { data: verified, error: verifyError } = await anonAuth().auth.verifyOtp({
    type: 'magiclink',
    token_hash: tokenHash,
  });
  if (verifyError || !verified.session) {
    throw new HTTPException(500, {
      message: verifyError?.message ?? 'Could not create a session.',
      cause: 'otp_session',
    });
  }

  if (profile.role !== 'customer') {
    return fail(c, 403, 'staff_sign_in', 'Staff sign in through this path is disabled. Use the staff flow.');
  }
  await recordSignIn(profile.id, c);
  return c.json(authSession(verified.session, profile as AuthProfile));
});

app.post('/auth/refresh', async (c) => {
  const body = (await c.req.json().catch(() => null)) as { refreshToken?: unknown } | null;
  const refreshToken = typeof body?.refreshToken === 'string' ? body.refreshToken : '';
  if (!refreshToken) return fail(c, 401, 'invalid_refresh', 'Sign in again.');

  const { data, error } = await anonAuth().auth.refreshSession({ refresh_token: refreshToken });
  if (error || !data.session) return fail(c, 401, 'invalid_refresh', 'Sign in again.');

  const profile = await authProfile(data.session.user.id);
  if (!profile) {
    return fail(c, 403, 'no_profile', 'No Gabfix profile is linked to this account.');
  }
  if (profile.status !== 'active') return fail(c, 403, 'deactivated', 'This account is deactivated.');
  return c.json(authSession(data.session, profile));
});



customerPhoneRoutes(app, {
  admin,
  session,
  fail,
  normalizePhone,
  otpHash,
  tokenHash,
  recordPhoneEvent,
  OTP_TTL_MINUTES,
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_SECONDS,
  OTP_CODE_LENGTH,
  OTP_DEFAULT_CODE,
  OTP_DEBUG_RESPONSE,
  authProfile,
  authSession,
});

// Staff access: public staff routes + Phase 8 bypass guards.
// Public routes authenticate the caller with the anon key as `apikey` + bearer.
// Owner routes require a session whose profile has role `admin`.
registerStaffRoutes(app, {
  admin,
  anonAuth,
  session,
  fail,
  normalizePhone,
  serviceKey: SERVICE_KEY,
  otpDebug: false,
});

type ServiceOptionRow = {
  id: string;
  service_id: string;
  name: string;
  description: string | null;
  price: number | string;
  duration_minutes: number;
  max_quantity: number;
  display_order: number;
  is_addon: boolean;
  group_name?: string | null;
};

/** Item-based fixed pricing: the public shape of one active service item. */
const serviceOptionPayload = (row: ServiceOptionRow) => ({
  id: row.id,
  name: row.name,
  description: row.description ?? undefined,
  price: money(row.price),
  durationMinutes: row.duration_minutes,
  maxQuantity: row.max_quantity,
  displayOrder: row.display_order,
  isAddon: row.is_addon,
  group: row.group_name ?? undefined,
});

/** The cheapest active item, or null when a service has no active items. */
const cheapestOptionPrice = (items: { price: number; isAddon?: boolean }[]): number | null => {
  const priced = items.filter((item) => !item.isAddon && item.price > 0);
  return priced.length ? Math.min(...priced.map((item) => item.price)) : null;
};

const cataloguePayload = async () => {
  const db = admin;
  const [categories, services, forms, options] = await Promise.all([
    db
      .from('categories')
      .select('id, slug, parent_id, name, description, image_path, display_order, active')
      .eq('active', true)
      .order('display_order'),
    db
      .from('services')
      .select('id, category_id, name, description, slug, image_path, image_focus, pricing_type, price, duration_minutes, popular_rank, tag, active, items_title, booking_mode, express_percent')
      .eq('active', true)
      .order('name'),
    db
      .from('service_form_definitions')
      .select('id, service_id, category_id, version, schema, is_current')
      .eq('is_current', true),
    db
      .from('service_options')
      .select('id, service_id, name, description, price, duration_minutes, max_quantity, display_order, is_addon, group_name')
      .eq('active', true)
      .order('display_order')
      .order('name'),
  ]);
  const error = categories.error ?? services.error ?? forms.error ?? options.error;
  if (error) throw new HTTPException(500, { message: error.message, cause: 'catalogue_read' });

  const categoryRows = categories.data ?? [];
  const categoryByUuid = new Map(categoryRows.map((row) => [row.id, row]));
  // A service only reaches customers while its category is live too.
  const liveCategoryIds = new Set(categoryRows.map((row) => row.id));

  const optionsByService = new Map<string, ServiceOptionRow[]>();
  for (const row of (options.data ?? []) as ServiceOptionRow[]) {
    const list = optionsByService.get(row.service_id) ?? [];
    list.push(row);
    optionsByService.set(row.service_id, list);
  }

  return {
    categories: categoryRows.map((row) => ({
      id: row.slug,
      uuid: row.id,
      name: row.name,
      caption: row.description ?? '',
      description: row.description,
      order: row.display_order,
      displayOrder: row.display_order,
      parentId: row.parent_id ? (categoryByUuid.get(row.parent_id)?.slug ?? row.parent_id) : undefined,
      imagePath: row.image_path,
      active: row.active,
    })),
    services: (services.data ?? [])
      .filter((row) => liveCategoryIds.has(row.category_id))
      .map((row) => {
        // Items only apply to fixed services. Hourly and quote services keep
        // their single price and duration.
        const items =
          row.pricing_type === 'fixed'
            ? (optionsByService.get(row.id) ?? []).map(serviceOptionPayload)
            : [];
        const fromPrice = cheapestOptionPrice(items);
        return {
          id: row.id,
          slug: row.slug,
          name: row.name,
          tagline: row.description ?? '',
          description: row.description,
          categoryId: categoryByUuid.get(row.category_id)?.slug ?? row.category_id,
          categoryUuid: row.category_id,
          pricingMode: row.pricing_type,
          pricingType: row.pricing_type,
          fixedPrice: row.pricing_type === 'fixed' ? (fromPrice ?? money(row.price)) : undefined,
          basePrice: row.pricing_type === 'fixed' ? (fromPrice ?? money(row.price)) : money(row.price),
          durationMinutes: row.duration_minutes,
          bookingMode: row.booking_mode === 'pickup' ? 'pickup' : 'visit',
          expressPercent: Number(row.express_percent ?? 0),
          itemsTitle: row.items_title ?? undefined,
          items,
          popularRank: row.popular_rank ?? undefined,
          tag: row.tag ?? undefined,
          cardImage: catalogueImageUrl(row.image_path),
          imagePath: row.image_path,
          imageFocus: row.image_focus ?? undefined,
          active: row.active,
        };
      }),
    forms: (forms.data ?? []).map((row) => ({
      id: row.id,
      serviceId: row.service_id,
      categoryId: row.category_id
        ? (categoryByUuid.get(row.category_id)?.slug ?? row.category_id)
        : null,
      version: row.version,
      schema: row.schema,
    })),
  };
};

app.get('/catalogue', async (c) => c.json(await cataloguePayload(c)));
// Client discovery currently calls /services; keep it compatible.
app.get('/services', async (c) => c.json(await cataloguePayload(c)));
app.get('/service-categories', async (c) => {
  const payload = await cataloguePayload(c);
  return c.json({ categories: payload.categories });
});

// Public: the schedule step asks for bookable starts before sign-in on some paths.
// Bookings are no longer tied to a technician's roster or existing jobs: every
// hour of the day (00:00 to 23:00) is offered, including same-day starts that are
// still ahead, and dispatch assigns a crew afterwards.
app.get('/availability', async (c) => {
  const slug = (c.req.query('service') ?? '').trim();
  const dateISO = (c.req.query('date') ?? '').trim();
  if (!slug) return fail(c, 400, 'invalid_request', 'Tell us which service you are booking.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateISO)) {
    return fail(c, 400, 'invalid_request', 'Use a date in YYYY-MM-DD format.');
  }

  const date = new Date(`${dateISO}T12:00:00+03:00`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== dateISO) {
    return fail(c, 400, 'invalid_request', 'That date does not exist.');
  }

  const todayISO = kampalaDateISO(new Date());
  if (dateISO < todayISO) return c.json({ slots: [] });

  const { data: service, error: serviceError } = await admin
    .from('services')
    .select('id')
    .eq('slug', slug)
    .eq('active', true)
    .maybeSingle();
  if (serviceError) throw new HTTPException(500, { message: serviceError.message, cause: 'service_read' });
  if (!service) return fail(c, 404, 'not_found', 'That service is not available.');

  // Only a start that has already passed is closed; 00:00 is offered as soon as
  // the day begins, so the first slot is never shifted later by a lead time.
  const earliestStart = Date.now();
  const slots = Array.from(
    { length: BOOKING_LAST_HOUR - BOOKING_FIRST_HOUR + 1 },
    (_, index) => {
      const hour = BOOKING_FIRST_HOUR + index;
      const label = `${String(hour).padStart(2, '0')}:00`;
      const slotStart = new Date(`${dateISO}T${label}:00+03:00`).getTime();
      const open = slotStart >= earliestStart;
      return { time: label, available: open, remaining: open ? 9 : 0 };
    },
  );

  return c.json({ slots });
});

app.get('/search', async (c) => {
  const term = (c.req.query('q') ?? '').trim().toLowerCase();
  if (!term) return c.json({ services: [] });
  const payload = await cataloguePayload();
  const services = payload.services.filter((service) =>
    `${service.name} ${service.tagline} ${service.tag ?? ''} ${service.slug}`.toLowerCase().includes(term),
  );
  return c.json({ services });
});

/** The compact booking card the dashboard slices use (P4). */
const homeBookingSlice = (row: {
  id: string;
  status: string;
  scheduled_start: string | null;
  created_at: string | null;
  total_price: unknown;
  booking_items?: { services?: { slug?: string | null; name?: string | null; image_path?: string | null } | null }[] | null;
  addresses?: { area?: string | null; line1?: string | null } | null;
  job_assignments?: { status?: string | null; technician_profiles?: { display_name?: string | null; profiles?: { full_name?: string | null } | null } | null }[] | null;
}) => {
  const service = (row.booking_items ?? [])[0]?.services ?? null;
  const crew = (row.job_assignments ?? []).find((assignment) => assignment.status !== 'removed');
  const technician = crew?.technician_profiles ?? null;
  return {
    id: row.id,
    status: row.status,
    scheduledStart: row.scheduled_start,
    createdAt: row.created_at,
    total: money(row.total_price),
    serviceName: service?.name ?? 'Gabfix clean',
    serviceSlug: service?.slug ?? null,
    cardImage: catalogueImageUrl(service?.image_path),
    area: row.addresses?.area ?? null,
    address: row.addresses?.line1 ?? null,
    cleanerName: technician?.display_name ?? technician?.profiles?.full_name ?? null,
  };
};

/**
 * `GET /home` – the dashboard in one call (P4): the catalogue, the popular list,
 * live promos and the caller's booking slices. Public; the slices come back only
 * for a signed-in customer. Home previously made three separate calls for this.
 */
app.get('/home', async (c) => {
  const viewer = await optionalSession(c);
  const [catalogue, promos] = await Promise.all([cataloguePayload(), dashboardPromos(viewer)]);

  const popularServices = catalogue.services
    .filter((service) => service.active !== false)
    .sort(
      (a, b) =>
        (a.popularRank ?? Number.MAX_SAFE_INTEGER) - (b.popularRank ?? Number.MAX_SAFE_INTEGER),
    )
    .slice(0, 4);

  type Slice = ReturnType<typeof homeBookingSlice>;
  let nextBooking: Slice | null = null;
  let rebookable: Slice | null = null;
  let latestCompleted: Slice | null = null;
  let recent: Slice[] = [];
  const stats = { bookings: 0, upcoming: 0, completed: 0 };

  if (viewer) {
    const { data, error } = await viewer.db
      .from('bookings')
      .select(
        'id, status, scheduled_start, created_at, total_price, booking_items(services(slug, name, image_path)), addresses(area, line1), job_assignments(status, technician_profiles(display_name, profiles(full_name)))',
      )
      .order('created_at', { ascending: false });
    if (error) throw new HTTPException(500, { message: error.message, cause: 'bookings_read' });

    const slices = (data ?? []).map((row) => homeBookingSlice(row as never));
    const startOf = (slice: Slice) =>
      slice.scheduledStart ? Date.parse(slice.scheduledStart) : Number.MAX_SAFE_INTEGER;
    const now = Date.now();

    stats.bookings = slices.length;
    stats.upcoming = slices.filter((slice) => slice.status === 'upcoming').length;
    stats.completed = slices.filter((slice) => slice.status === 'completed').length;

    recent = slices.slice(0, 3);
    nextBooking =
      slices
        .filter((slice) => slice.status === 'upcoming' && startOf(slice) >= now)
        .sort((a, b) => startOf(a) - startOf(b))[0] ?? null;
    // Book again and "how did it go?" both read the newest booking that is not upcoming.
    rebookable = slices.find((slice) => slice.status !== 'upcoming') ?? null;
    latestCompleted = slices.find((slice) => slice.status === 'completed') ?? null;
  }

  return c.json({
    services: catalogue.services,
    categories: catalogue.categories,
    popularServices,
    promos,
    nextBooking,
    rebookable,
    latestCompleted,
    recent,
    stats,
  });
});

// Public: the service landing page can open before sign-in.
/** A service's current definition, else its category's, else the global default. */
async function effectiveFormDefinition(serviceId: string, categoryId: string) {
  const defs = await currentDefinitions([serviceId], [categoryId]);
  return defs.service.get(serviceId) ?? defs.category.get(categoryId) ?? defs.fallback ?? null;
}

/** Returns the current form definitions for services, categories, and the global default.
 * Resolution order: service form → category form → global default. */
async function currentDefinitions(serviceIds: string[], categoryIds: string[]) {
  const [byService, byCategory, fallback] = await Promise.all([
    serviceIds.length
      ? admin.from('service_form_definitions').select('id, service_id, category_id, version, schema, is_current, is_default')
          .eq('is_current', true).in('service_id', serviceIds)
      : Promise.resolve({ data: [], error: null }),
    categoryIds.length
      ? admin.from('service_form_definitions').select('id, service_id, category_id, version, schema, is_current, is_default')
          .eq('is_current', true).in('category_id', categoryIds)
      : Promise.resolve({ data: [], error: null }),
    admin.from('service_form_definitions').select('id, service_id, category_id, version, schema, is_current, is_default')
      .eq('is_current', true).eq('is_default', true).maybeSingle(),
  ]);
  const failure = byService.error ?? byCategory.error ?? fallback.error;
  if (failure) throw new HTTPException(500, { message: failure.message, cause: 'forms_read' });
  return {
    service: new Map((byService.data ?? []).map((f) => [f.service_id, f as FormDefinition])),
    category: new Map((byCategory.data ?? []).map((f) => [f.category_id, f as FormDefinition])),
    fallback: (fallback.data ?? null) as FormDefinition | null,
  };
}

// The client caches this per service and sends the id back with the booking.
app.get('/services/:slug/form', async (c) => {
  const { data: service, error } = await admin
    .from('services')
    .select('id, category_id')
    .eq('slug', c.req.param('slug'))
    .eq('active', true)
    .maybeSingle();
  if (error) throw new HTTPException(500, { message: error.message, cause: 'service_read' });
  if (!service) return fail(c, 404, 'not_found', 'That service is not available.');

  const { data: serviceCategory, error: categoryError } = await admin
    .from('categories')
    .select('active')
    .eq('id', service.category_id)
    .maybeSingle();
  if (categoryError) throw new HTTPException(500, { message: categoryError.message, cause: 'category_read' });
  if (!serviceCategory?.active) return fail(c, 404, 'not_found', 'That service is not available.');

  const definition = await effectiveFormDefinition(service.id, service.category_id);
  if (!definition) return c.json({ definition: null });

  return c.json({
    definition: {
      id: definition.id,
      version: definition.version,
      serviceId: definition.service_id ?? null,
      categoryId: definition.category_id ?? null,
      schema: definition.schema,
    },
  });
});

app.get('/services/:slug', async (c) => {
  const db = admin;
  const slug = c.req.param('slug');
  const { data: service, error } = await db
    .from('services')
    .select('id, category_id, name, description, slug, image_path, image_focus, pricing_type, price, duration_minutes, popular_rank, tag, active, items_title, booking_mode, express_percent, includes, excludes, highlights, how_it_works, prep, hero_icon, duration_label, area_label, guarantee, cta_caption, cta_label, faqs')
    .eq('slug', slug)
    .eq('active', true)
    .maybeSingle();
  if (error) throw new HTTPException(500, { message: error.message, cause: 'service_read' });
  if (!service) return fail(c, 404, 'not_found', 'That service is not available.');

  const [form, { data: category }, { data: optionRows, error: optionsError }] = await Promise.all([
    effectiveFormDefinition(service.id, service.category_id),
    db.from('categories').select('slug, active').eq('id', service.category_id).maybeSingle(),
    db
      .from('service_options')
      .select('id, service_id, name, description, price, duration_minutes, max_quantity, display_order, is_addon, group_name')
      .eq('service_id', service.id)
      .eq('active', true)
      .order('display_order')
      .order('name'),
  ]);
  if (optionsError) throw new HTTPException(500, { message: optionsError.message, cause: 'service_read' });
  if (!category?.active) return fail(c, 404, 'not_found', 'That service is not available.');

  const items =
    service.pricing_type === 'fixed'
      ? ((optionRows ?? []) as ServiceOptionRow[]).map(serviceOptionPayload)
      : [];
  const fromPrice = cheapestOptionPrice(items);

  const servicePayload = {
    id: service.id,
    slug: service.slug,
    name: service.name,
    tagline: service.description ?? '',
    description: service.description,
    categoryId: category?.slug ?? service.category_id,
    categoryUuid: service.category_id,
    pricingMode: service.pricing_type,
    fixedPrice:
      service.pricing_type === 'fixed' ? (fromPrice ?? money(service.price)) : undefined,
    basePrice: service.pricing_type === 'fixed' ? (fromPrice ?? money(service.price)) : money(service.price),
    durationMinutes: service.duration_minutes,
    bookingMode: service.booking_mode === 'pickup' ? 'pickup' : 'visit',
    expressPercent: Number(service.express_percent ?? 0),
    itemsTitle: service.items_title ?? undefined,
    items,
    popularRank: service.popular_rank ?? undefined,
    tag: service.tag ?? undefined,
    cardImage: catalogueImageUrl(service.image_path),
    imagePath: service.image_path,
    imageFocus: service.image_focus ?? undefined,
    active: service.active,
    heroIcon: service.hero_icon ?? undefined,
    durationLabel: service.duration_label ?? undefined,
    areaLabel: service.area_label ?? undefined,
    guarantee: service.guarantee ?? undefined,
    ctaCaption: service.cta_caption ?? undefined,
    ctaLabel: service.cta_label ?? undefined,
  };

  return c.json({
    service: servicePayload,
    form,
    content: {
      slug: service.slug,
      cardImage: catalogueImageUrl(service.image_path),
      heroImage: catalogueImageUrl(service.image_path),
      heroIcon: service.hero_icon ?? undefined,
      intro: service.description ?? '',
      includes: service.includes ?? undefined,
      excludes: service.excludes ?? undefined,
      highlights: service.highlights ?? undefined,
      howItWorks: Array.isArray(service.how_it_works) ? service.how_it_works : undefined,
      prep: service.prep ?? undefined,
      faqs: Array.isArray(service.faqs) ? service.faqs : undefined,
    },
  });
});

// Places proxy ----------------------------------------------------------------
// The client never holds a Google key: address suggestions come through this API,
// which rate-limits per user and can be switched off by unsetting the key. The app
// falls back to its bundled places whenever this answers 503.

const GOOGLE_SERVER_KEY = Deno.env.get('GOOGLE_SERVER_API_KEY') ?? '';

// Best-effort per-user limiter. It lives in one isolate's memory, so it slows abuse
// but is not a hard guarantee; the Google daily quota is the hard stop.
const placeHits = new Map<string, number[]>();
function placesRateLimited(userId: string, perMinute = 40): boolean {
  const now = Date.now();
  const recent = (placeHits.get(userId) ?? []).filter((t) => now - t < 60_000);
  recent.push(now);
  placeHits.set(userId, recent);
  return recent.length > perMinute;
}

// Kampala centre, 50 km bias. Results favour this area but are not limited to it.
const KAMPALA = { latitude: 0.3476, longitude: 32.5825 };

app.post('/places/autocomplete', async (c) => {
  const { userId } = await session(c);
  if (!GOOGLE_SERVER_KEY) {
    return fail(c, 503, 'places_unavailable', 'Address search is not configured.');
  }
  if (placesRateLimited(userId)) {
    return fail(c, 429, 'rate_limited', 'Too many searches. Try again shortly.');
  }

  const body = (await c.req.json().catch(() => ({}))) as {
    input?: unknown;
    sessionToken?: unknown;
  };
  const input = typeof body.input === 'string' ? body.input.trim().slice(0, 120) : '';
  const sessionToken =
    typeof body.sessionToken === 'string' ? body.sessionToken.slice(0, 64) : '';
  if (input.length < 3) return c.json({ suggestions: [] });
  if (!sessionToken) return fail(c, 400, 'bad_request', 'A session token is required.');

  const response = await fetch('https://places.googleapis.com/v1/places:autocomplete', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': GOOGLE_SERVER_KEY,
      // Only the fields we use keep the response small.
      'X-Goog-FieldMask':
        'suggestions.placePrediction.placeId,suggestions.placePrediction.structuredFormat',
    },
    body: JSON.stringify({
      input,
      sessionToken,
      languageCode: 'en',
      includedRegionCodes: ['ug'],
      locationBias: { circle: { center: KAMPALA, radius: 50000 } },
    }),
  });
  if (!response.ok) {
    console.error('[places] autocomplete failed', response.status, await response.text());
    return fail(c, 502, 'places_failed', 'Address search is unavailable right now.');
  }
  const data = (await response.json()) as {
    suggestions?: {
      placePrediction?: {
        placeId: string;
        structuredFormat?: {
          mainText?: { text?: string };
          secondaryText?: { text?: string };
        };
      };
    }[];
  };
  const suggestions = (data.suggestions ?? [])
    .map((item) => item.placePrediction)
    .filter((prediction): prediction is NonNullable<typeof prediction> =>
      Boolean(prediction?.placeId),
    )
    .slice(0, 6)
    .map((prediction) => ({
      placeId: prediction.placeId,
      name: prediction.structuredFormat?.mainText?.text ?? '',
      address: prediction.structuredFormat?.secondaryText?.text ?? '',
    }));
  return c.json({ suggestions });
});

app.get('/places/:placeId', async (c) => {
  const { userId } = await session(c);
  if (!GOOGLE_SERVER_KEY) {
    return fail(c, 503, 'places_unavailable', 'Address search is not configured.');
  }
  if (placesRateLimited(userId, 20)) {
    return fail(c, 429, 'rate_limited', 'Too many requests.');
  }

  const placeId = c.req.param('placeId');
  if (!/^[A-Za-z0-9_-]{10,200}$/.test(placeId)) {
    return fail(c, 400, 'bad_request', 'Invalid place.');
  }
  const sessionToken = (c.req.query('session') ?? '').slice(0, 64);

  const url = new URL(`https://places.googleapis.com/v1/places/${placeId}`);
  if (sessionToken) url.searchParams.set('sessionToken', sessionToken);

  const response = await fetch(url, {
    headers: {
      'X-Goog-Api-Key': GOOGLE_SERVER_KEY,
      // Essentials-tier fields only; displayName/photos/reviews cost more.
      'X-Goog-FieldMask': 'id,formattedAddress,location,addressComponents',
    },
  });
  if (!response.ok) {
    console.error('[places] details failed', response.status, await response.text());
    return fail(c, 502, 'places_failed', 'Could not load that place.');
  }
  const place = (await response.json()) as {
    id: string;
    formattedAddress?: string;
    location?: { latitude: number; longitude: number };
    addressComponents?: { longText?: string; types?: string[] }[];
  };
  if (!place.location) return fail(c, 404, 'not_found', 'That place has no location.');

  const part = (...types: string[]) =>
    place.addressComponents?.find((component) =>
      types.some((type) => component.types?.includes(type)),
    )?.longText;

  return c.json({
    place: {
      placeId: place.id,
      formattedAddress: place.formattedAddress ?? '',
      street: [part('street_number'), part('route')].filter(Boolean).join(' '),
      area:
        part('sublocality_level_1', 'sublocality', 'neighborhood') ?? part('locality') ?? '',
      lat: place.location.latitude,
      lng: place.location.longitude,
    },
  });
});

// Reverse geocode (Google Geocoding API) used by "Use my current location" when the
// server key is present. Falls back is handled by the client (device geocoder).
app.get('/geocode/reverse', async (c) => {
  await session(c);
  if (!GOOGLE_SERVER_KEY) {
    return fail(c, 503, 'geocode_unavailable', 'Geocoding is not configured.');
  }
  const lat = Number(c.req.query('lat'));
  const lng = Number(c.req.query('lng'));
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return fail(c, 400, 'bad_request', 'Valid coordinates are required.');
  }

  const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
  url.searchParams.set('latlng', `${lat},${lng}`);
  url.searchParams.set('key', GOOGLE_SERVER_KEY);
  url.searchParams.set('result_type', 'street_address|route|neighborhood|sublocality|locality');

  const response = await fetch(url);
  if (!response.ok) {
    console.error('[geocode] reverse failed', response.status, await response.text());
    return fail(c, 502, 'geocode_failed', 'Could not resolve that location.');
  }
  const data = (await response.json()) as {
    status?: string;
    results?: Array<{
      formatted_address?: string;
      address_components?: { long_name?: string; types?: string[] }[];
    }>;
  };
  if (data.status !== 'OK' || !data.results?.[0]) {
    return fail(c, 404, 'not_found', 'No address was found for that location.');
  }
  const best = data.results[0];
  const part = (...types: string[]) =>
    best.address_components?.find((component) =>
      types.some((type) => component.types?.includes(type)),
    )?.long_name;
  return c.json({
    result: {
      formattedAddress: best.formatted_address ?? '',
      street: [part('street_number'), part('route')].filter(Boolean).join(' '),
      area: part('sublocality_level_1', 'sublocality', 'neighborhood') ?? part('locality') ?? '',
      lat,
      lng,
    },
  });
});

app.get('/bookings', async (c) => {
  const { db } = await session(c);
  // A failed authorisation only holds a booking for 30 minutes; sweep on read so a
  // hold expires even when no scheduler is running.
  await admin.rpc('bookings_expire_unpaid');
  const { data, error } = await db
    .from('bookings')
    .select('id, reference, status, source, scheduled_start, scheduled_end, billed_hours, total_price, technicians_needed, notes, cancel_reason, created_at, address_id, booking_items(id, service_id, option_id, option_name, quantity, price, services(slug, name)), addresses(label, line1, line2, area), job_assignments(technician_id, crew_role, status, technician_profiles(display_name, photo_path, profiles(full_name)))')
    .order('scheduled_start', { ascending: false });
  if (error) throw new HTTPException(500, { message: error.message, cause: 'bookings_read' });

  const rows = data ?? [];
  // `payments` is not readable by customers under RLS, and the customer's app needs
  // the money the desk and the cleaner recorded (including cash collected on site),
  // so the ledger is totalled with the service role over the caller's own bookings.
  const { data: paymentRows, error: paymentError } = rows.length
    ? await admin
        .from('payments')
        .select('booking_id, amount, method, status, paid_at')
        .in('booking_id', rows.map((row) => row.id))
        .eq('status', 'paid')
    : { data: [], error: null };
  if (paymentError) throw new HTTPException(500, { message: paymentError.message, cause: 'payments_read' });

  // Trade checklist answers marked for customers. RLS already limits a customer
  // to their own customer-visible rows; the filter keeps the response small.
  const { data: checklistRows, error: checklistError } = rows.length
    ? await db
        .from('job_checklist_answers')
        .select('booking_id, value, job_checklist_items(label, position, customer_visible)')
        .in('booking_id', rows.map((row) => row.id))
    : { data: [], error: null };
  if (checklistError) throw new HTTPException(500, { message: checklistError.message, cause: 'checklist_read' });

  const checklistByBooking = new Map<string, { label: string; value: string; position: number }[]>();
  for (const entry of (checklistRows ?? []) as {
    booking_id: string;
    value: string;
    job_checklist_items: { label: string; position: number; customer_visible: boolean } | null;
  }[]) {
    const item = entry.job_checklist_items;
    if (!item?.customer_visible) continue;
    const list = checklistByBooking.get(entry.booking_id) ?? [];
    list.push({ label: item.label, value: entry.value, position: item.position });
    checklistByBooking.set(entry.booking_id, list);
  }
  for (const list of checklistByBooking.values()) {
    list.sort((a, b) => a.position - b.position || a.label.localeCompare(b.label));
  }

  const ledger = new Map<string, { paid: number; cash: number; lastCashAt: string | null }>();
  for (const payment of paymentRows ?? []) {
    const entry = ledger.get(payment.booking_id) ?? { paid: 0, cash: 0, lastCashAt: null };
    entry.paid += money(payment.amount);
    if (payment.method === 'cash') {
      entry.cash += money(payment.amount);
      const paidAt = payment.paid_at ?? null;
      if (paidAt && (!entry.lastCashAt || paidAt > entry.lastCashAt)) entry.lastCashAt = paidAt;
    }
    ledger.set(payment.booking_id, entry);
  }

  return c.json({
    bookings: rows.map((row) => ({
      id: row.id,
      reference: row.reference,
      status: row.status,
      source: row.source,
      scheduledStart: row.scheduled_start,
      scheduledEnd: row.scheduled_end,
      billedHours: row.billed_hours === null ? null : Number(row.billed_hours),
      total: money(row.total_price),
      /** Every settled payment, digital or cash, as the desk keeps it. */
      paidTotal: money(ledger.get(row.id)?.paid),
      cashPaid: money(ledger.get(row.id)?.cash),
      cashPaidAt: ledger.get(row.id)?.lastCashAt ?? null,
      techniciansNeeded: row.technicians_needed,
      notes: row.notes,
      cancelReason: row.cancel_reason ?? null,
      createdAt: row.created_at,
      address: row.addresses,
      items: row.booking_items,
      checklist: (checklistByBooking.get(row.id) ?? []).map((item) => ({
        label: item.label,
        value: item.value,
      })),
      assignments: (row.job_assignments ?? [])
        .filter((assignment) => assignment.status !== 'removed')
        .map((assignment) => {
          const technician = assignment.technician_profiles as {
            display_name?: string | null;
            photo_path?: string | null;
            profiles?: { full_name?: string | null } | null;
          } | null;
          return {
            technicianId: assignment.technician_id,
            name: technician?.display_name ?? technician?.profiles?.full_name ?? 'Gabfix cleaner',
            photoUrl: publicBucketUrl(TECHNICIAN_PHOTO_BUCKET, technician?.photo_path),
            role: assignment.crew_role,
            status: assignment.status,
          };
        }),
    })),
  });
});

app.get('/bookings/:id', async (c) => {
  const { db } = await session(c);
  await admin.rpc('bookings_expire_unpaid');
  const { data, error } = await db
    .from('bookings')
    .select('*, booking_items(*), booking_form_snapshots(*), addresses(*), job_assignments(id, technician_id, crew_role, status)')
    .eq('id', c.req.param('id'))
    .maybeSingle();
  if (error) throw new HTTPException(500, { message: error.message, cause: 'booking_read' });
  if (!data) return fail(c, 404, 'not_found', 'That booking was not found.');
  return c.json({ booking: data });
});

// Live tracking ---------------------------------------------------------------
// The technician app posts its position while a job is travelling or running; the
// customer app polls the booking for it. Only the latest point is stored and the
// `bookings_clear_technician_location` trigger deletes it when the job ends.

const TRACKING_STATUSES = ['on_the_way', 'in_progress'];

const haversineKm = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
};

// Motorcycle route from the technician to the job address. The technician team
// travels by motorbike, so the request uses Google's TWO_WHEELER travel mode.
const ROUTE_CACHE_MS = 60_000;
const ROUTE_MOVE_KM = 0.5;
const ROUTES_API_URL = 'https://routes.googleapis.com/directions/v2:computeRoutes';

const firstPolylinePoint = (encoded: string): { lat: number; lng: number } | null => {
  try {
    const readValue = (start: number): [number, number] => {
      let index = start;
      let result = 0;
      let shift = 0;
      let byte = 0;
      do {
        byte = encoded.charCodeAt(index++) - 63;
        result |= (byte & 0x1f) << shift;
        shift += 5;
      } while (byte >= 0x20);
      const value = result & 1 ? ~(result >> 1) : result >> 1;
      return [value, index];
    };
    const [latDelta, afterLat] = readValue(0);
    const [lngDelta] = readValue(afterLat);
    return { lat: latDelta / 1e5, lng: lngDelta / 1e5 };
  } catch {
    return null;
  }
};

async function fetchRoadRoute(
  origin: { lat: number; lng: number },
  destination: { lat: number; lng: number },
): Promise<{ polyline: string; etaSeconds: number } | null> {
  if (!GOOGLE_SERVER_KEY) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(ROUTES_API_URL, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': GOOGLE_SERVER_KEY,
        'X-Goog-FieldMask': 'routes.duration,routes.polyline.encodedPolyline',
      },
      body: JSON.stringify({
        origin: { location: { latLng: { latitude: origin.lat, longitude: origin.lng } } },
        destination: {
          location: { latLng: { latitude: destination.lat, longitude: destination.lng } },
        },
        travelMode: 'TWO_WHEELER',
        routingPreference: 'TRAFFIC_UNAWARE',
      }),
    });
    if (!response.ok) {
      console.error('[routes] computeRoutes failed', response.status, await response.text());
      return null;
    }
    const data = (await response.json()) as {
      routes?: { duration?: string; polyline?: { encodedPolyline?: string } }[];
    };
    const route = data.routes?.[0];
    const polyline = route?.polyline?.encodedPolyline;
    const etaSeconds = Number((route?.duration ?? '').replace(/s$/, ''));
    if (!polyline || !Number.isFinite(etaSeconds) || etaSeconds <= 0) return null;
    return { polyline, etaSeconds: Math.round(etaSeconds) };
  } catch (error) {
    console.error('[routes] computeRoutes error', error);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

app.post('/technician/location', async (c) => {
  const { profile } = await session(c);
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const bookingRef = typeof body.bookingId === 'string' ? body.bookingId.trim() : '';
  const lat = Number(body.lat);
  const lng = Number(body.lng);
  const capturedAt = new Date(typeof body.capturedAt === 'string' ? body.capturedAt : Date.now());
  if (
    !bookingRef ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return fail(c, 400, 'bad_request', 'A booking and valid coordinates are required.');
  }
  if (Number.isNaN(capturedAt.getTime()) || capturedAt.getTime() > Date.now() + 60_000) {
    return fail(c, 400, 'bad_request', 'Invalid capture time.');
  }

  // The technician app shows the reference; the desk passes the UUID.
  const booking = await bookingByReferenceOrId(bookingRef);
  if (!booking) return fail(c, 403, 'not_allowed', 'Location sharing is not active for this job.');

  const { data: assignment } = await admin
    .from('job_assignments')
    .select('id')
    .eq('booking_id', booking.id)
    .eq('technician_id', profile.id)
    .neq('status', 'removed')
    .maybeSingle();
  if (!assignment || !TRACKING_STATUSES.includes(booking.status)) {
    return fail(c, 403, 'not_allowed', 'Location sharing is not active for this job.');
  }

  // Database-backed rate limit: one ping every 4 s per technician, and a ping
  // that predates the stored point is dropped instead of moving the pin backwards.
  const { data: existing } = await admin
    .from('technician_locations')
    .select('received_at, captured_at')
    .eq('technician_id', profile.id)
    .maybeSingle();
  if (existing) {
    if (Date.now() - new Date(existing.received_at).getTime() < 4000) {
      return c.json({ ok: true, skipped: 'rate' });
    }
    if (capturedAt.getTime() < new Date(existing.captured_at).getTime()) {
      return c.json({ ok: true, skipped: 'stale' });
    }
  }

  const numberOrNull = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : null);
  const { error } = await admin.from('technician_locations').upsert(
    {
      technician_id: profile.id,
      booking_id: booking.id,
      lat,
      lng,
      accuracy_m: numberOrNull(body.accuracy),
      heading: numberOrNull(body.heading),
      speed_mps: numberOrNull(body.speed),
      captured_at: capturedAt.toISOString(),
      received_at: new Date().toISOString(),
    },
    { onConflict: 'technician_id' },
  );
  if (error) throw new HTTPException(500, { message: error.message, cause: 'location_write' });
  return c.json({ ok: true });
});

app.get('/bookings/:id/tracking', async (c) => {
  const { db } = await session(c);
  // The app holds the reference; the desk may hold the UUID. Both resolve here.
  const resolved = await bookingByReferenceOrId(c.req.param('id'));
  if (!resolved) return fail(c, 404, 'not_found', 'That booking was not found.');
  // RLS: a customer only sees their own booking; the desk sees all.
  const { data: booking, error } = await db
    .from('bookings')
    .select('id, status, addresses(latitude, longitude, line1, area), job_assignments(technician_id, status, technician_profiles(display_name))')
    .eq('id', resolved.id)
    .maybeSingle();
  if (error) throw new HTTPException(500, { message: error.message, cause: 'tracking_read' });
  if (!booking) return fail(c, 404, 'not_found', 'That booking was not found.');

  const status = booking.status as string;
  const destRow = booking.addresses as
    | { latitude: number | null; longitude: number | null; line1: string; area: string | null }
    | null;
  const destination =
    destRow?.latitude != null && destRow?.longitude != null
      ? { lat: destRow.latitude, lng: destRow.longitude, label: destRow.area ?? destRow.line1 }
      : undefined;

  const payload: Record<string, unknown> = {
    status,
    destination,
    updatedAt: new Date().toISOString(),
  };

  // Coordinates are shared only while the job is trackable.
  if (TRACKING_STATUSES.includes(status)) {
    const assignments =
      (booking.job_assignments as
        | {
            technician_id: string;
            status: string;
            technician_profiles?: { display_name?: string | null } | null;
          }[]
        | null) ?? [];
    // Any active crew member may share location, not only the first assignment.
    const activeIds = assignments
      .filter((row) => row.status !== 'removed')
      .map((row) => row.technician_id);

    const { data: loc } = activeIds.length
      ? await admin
          .from('technician_locations')
          .select('technician_id, lat, lng, captured_at, route_polyline, route_eta_seconds, route_updated_at')
          .eq('booking_id', booking.id)
          .in('technician_id', activeIds)
          .order('captured_at', { ascending: false })
          .limit(1)
          .maybeSingle()
      : { data: null };

    const lead = assignments.find((row) => row.technician_id === loc?.technician_id);
    if (lead) {
      const name = lead.technician_profiles?.display_name ?? null;
      const initials = name
        ? name.split(' ').filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('')
        : undefined;
      if (loc) {
        payload.cleaner = { id: lead.technician_id, name, initials, lat: loc.lat, lng: loc.lng };
        payload.updatedAt = loc.captured_at;
        let routePolyline: string | null = loc.route_polyline ?? null;
        let routeEtaSeconds: number | null = loc.route_eta_seconds ?? null;

        if (status === 'on_the_way' && destination) {
          const origin = { lat: loc.lat, lng: loc.lng };
          const routeAge = loc.route_updated_at
            ? Date.now() - new Date(loc.route_updated_at).getTime()
            : Infinity;
          const routeStart = routePolyline ? firstPolylinePoint(routePolyline) : null;
          const movedFar =
            !routeStart || haversineKm(routeStart, origin) > ROUTE_MOVE_KM;
          if (routeAge > ROUTE_CACHE_MS || movedFar) {
            const route = await fetchRoadRoute(origin, destination);
            if (route) {
              routePolyline = route.polyline;
              routeEtaSeconds = route.etaSeconds;
              await admin
                .from('technician_locations')
                .update({
                  route_polyline: route.polyline,
                  route_eta_seconds: route.etaSeconds,
                  route_updated_at: new Date().toISOString(),
                })
                .eq('technician_id', lead.technician_id)
                .eq('booking_id', booking.id);
            }
          }
        }

        if (routePolyline) payload.routePolyline = routePolyline;
        if (status === 'on_the_way' && destination) {
          // Straight-line distance × 1.4 at 25 km/h until a road ETA is cached.
          const minutes =
            routeEtaSeconds != null
              ? Math.round(routeEtaSeconds / 60)
              : Math.max(
                  1,
                  Math.round(((haversineKm({ lat: loc.lat, lng: loc.lng }, destination) * 1.4) / 25) * 60),
                );
          payload.etaMinutes = minutes;
        }
      } else {
        payload.cleaner = { id: lead.technician_id, name, initials };
      }
    }
  }

  return c.json(payload);
});

// Receipt document ------------------------------------------------------------
// The desk emails receipts and support answers "what did I pay for?" from the
// same numbers the customer app prints. This returns the model, not markup: the
// client keeps `receiptHtml` as the single renderer, so a layout change cannot
// make two documents disagree.

app.get('/bookings/:id/receipt', async (c) => {
  const { db } = await session(c);
  // The app addresses a booking by its reference; support uses the UUID.
  const resolved = await bookingByReferenceOrId(c.req.param('id'));
  if (!resolved) return fail(c, 404, 'not_found', 'That booking was not found.');
  // RLS scopes this to the owner (the desk sees every booking).
  const { data: booking, error } = await db
    .from('bookings')
    .select(
      'id, reference, status, created_at, scheduled_start, scheduled_end, billed_hours, total_price, promo_code, promo_discount, customer_name, addresses(line1, area, latitude, longitude), booking_items(quantity, price, option_name, services(name)), payments(amount, method, provider, status, paid_at, kind)',
    )
    .eq('id', resolved.id)
    .maybeSingle();
  if (error) throw new HTTPException(500, { message: error.message, cause: 'receipt_read' });
  if (!booking) return fail(c, 404, 'not_found', 'That booking was not found.');

  type ItemRow = { quantity: number | null; price: number | null; option_name?: string | null; services?: { name?: string } | null };
  type PaymentRow = {
    amount: number | string;
    /** Ledger enum (app/cash); `provider` keeps the exact MoMo/card method. */
    method: string;
    provider: string | null;
    status: string;
    paid_at: string | null;
    kind: string | null;
  };

  const items = ((booking.booking_items as ItemRow[] | null) ?? []).map((row) => {
    const quantity = Number(row.quantity ?? 1);
    const unitPrice = Number(row.price ?? 0);
    return {
      // An item line is labelled with the saved item name; an older line keeps
      // the service name it was booked under.
      label: row.option_name ?? row.services?.name ?? 'Service',
      serviceName: row.services?.name ?? null,
      quantity,
      unitPrice,
      amount: Math.round(unitPrice * quantity),
    };
  });

  const payments = ((booking.payments as PaymentRow[] | null) ?? [])
    .filter((row) => row.status === 'paid')
    .sort((a, b) => new Date(a.paid_at ?? 0).getTime() - new Date(b.paid_at ?? 0).getTime());
  const paid = Math.round(payments.reduce((sum, row) => sum + Number(row.amount ?? 0), 0));
  const total = Number(booking.total_price ?? 0);
  const address = booking.addresses as
    | { line1?: string | null; area?: string | null }
    | null;

  return c.json({
    receipt: {
      id: booking.id,
      reference: booking.reference,
      status: booking.status,
      issuedAt: booking.created_at,
      serviceDate: booking.scheduled_start,
      serviceEnd: booking.scheduled_end,
      billedHours: booking.billed_hours == null ? null : Number(booking.billed_hours),
      customerName: booking.customer_name,
      address: address ? [address.line1, address.area].filter(Boolean).join(', ') : 'To confirm',
      lines: items,
      subtotal: Math.round(items.reduce((sum, line) => sum + line.amount, 0)),
      promoCode: booking.promo_code,
      promoDiscount: Number(booking.promo_discount ?? 0),
      total,
      paid,
      balance: Math.max(0, total - paid),
      paymentMethod: payments.at(-1)?.provider ?? payments.at(-1)?.method ?? null,
      payments: payments.map((row) => ({
        amount: Number(row.amount),
        method: row.provider ?? row.method,
        paidAt: row.paid_at,
        kind: row.kind,
      })),
    },
  });
});

// Guest links (L1 / D15) ------------------------------------------------------
// A staff-made booking can be shared without the app. The token is stored hashed,
// expires after 30 days, and the page shows only the D15-safe fields. The desk
// issues links; the page, its data and the feedback form are public.

const GUEST_SUPPORT_EMAIL = Deno.env.get('GUEST_SUPPORT_EMAIL') ?? 'gabfixuganda@gmail.com';
const GUEST_APP_URL = Deno.env.get('GUEST_APP_URL') ?? '';
// Base host for guest pages. Empty means "use the host this API runs on": the edge
// runtime reaches Supabase as `kong:8000`, so swap that for the public stack URL,
// which is localhost on a local stack and the project URL when hosted.
const GUEST_BASE_URL = (Deno.env.get('GUEST_BASE_URL') ?? '').trim().replace(/\/$/, '');
const PUBLIC_STACK_URL = SUPABASE_URL.includes('//kong:')
  ? 'http://127.0.0.1:54321'
  : SUPABASE_URL.replace(/\/$/, '');
const GUEST_API_BASE = `${PUBLIC_STACK_URL}/functions/v1/api`;

const guestHeaders = (c: Context) => {
  c.header('Cache-Control', 'no-store');
  c.header('Referrer-Policy', 'no-referrer');
  c.header('X-Robots-Tag', 'noindex, nofollow');
};

app.post('/bookings/:id/guest-link', async (c) => {
  const { profile } = await session(c);
  if (!isDeskRole(profile.role)) {
    return fail(c, 403, 'desk_only', 'Only the Gabfix desk can share a booking.');
  }

  const resolved = await bookingByReferenceOrId(c.req.param('id'));
  if (!resolved) return fail(c, 404, 'not_found', 'That booking was not found.');

  const { data, error } = await admin.rpc('guest_link_create', {
    p_booking: resolved.id,
    p_created_by: profile.id,
  });
  if (error) {
    if (error.code === 'GL006') return fail(c, 409, 'cancelled', error.message);
    if (error.code === 'GL001') return fail(c, 404, 'not_found', error.message);
    throw new HTTPException(500, { message: error.message, cause: 'guest_link_create' });
  }

  const link = data as { token: string; expiresAt: string };
  // Build the link on the host we are running on, not a fixed marketing site:
  // the guest page is served by this API function at /guest/:token.
  const apiBase = GUEST_BASE_URL || GUEST_API_BASE;
  return c.json(
    {
      guestLink: {
        token: link.token,
        path: `/guest/${link.token}`,
        url: `${apiBase}/guest/${link.token}`,
        expiresAt: link.expiresAt,
        reference: resolved.reference,
      },
    },
    201,
  );
});

app.delete('/bookings/:id/guest-link', async (c) => {
  const { profile } = await session(c);
  if (!isDeskRole(profile.role)) {
    return fail(c, 403, 'desk_only', 'Only the Gabfix desk can revoke a guest link.');
  }

  const resolved = await bookingByReferenceOrId(c.req.param('id'));
  if (!resolved) return fail(c, 404, 'not_found', 'That booking was not found.');

  const { error } = await admin.rpc('guest_link_revoke', { p_booking: resolved.id });
  if (error) {
    if (error.code === 'GL002') return fail(c, 404, 'not_found', error.message);
    throw new HTTPException(500, { message: error.message, cause: 'guest_link_revoke' });
  }

  return c.json({ revoked: true, reference: resolved.reference }, 200);
});

// Unknown, revoked and expired tokens all render the same neutral page: a wrong
// token must not reveal that some other booking exists.
app.get('/guest/:token', async (c) => {
  guestHeaders(c);
  const token = c.req.param('token');
  const { link } = await resolveGuestToken(admin, token);

  let payload: GuestPayload = { state: 'expired', expiresAt: null, booking: null };
  if (link) {
    try {
      payload = await loadGuestPayload(admin, link);
    } catch (error) {
      console.error('[api] guest page payload failed', error);
      return c.html(guestPageHtml(payload, token, { supportEmail: GUEST_SUPPORT_EMAIL }), 200);
    }
  }

  // A reverse proxy can serve this page under another path; it passes that
  // path in a header so the feedback form posts back through the same proxy.
  const publicPath = (c.req.header('X-Guest-Public-Path') ?? '').trim().replace(/\/$/, '');
  const pagePath = /^\/[A-Za-z0-9/_-]+$/.test(publicPath)
    ? publicPath
    : new URL(c.req.url).pathname;
  const feedbackPath = `${pagePath}/feedback`;
  return c.html(
    guestPageHtml(payload, token, {
      appUrl: GUEST_APP_URL || undefined,
      supportEmail: GUEST_SUPPORT_EMAIL,
      feedbackPath,
    }),
    200,
  );
});

app.get('/guest/:token/data', async (c) => {
  guestHeaders(c);
  const token = c.req.param('token');
  const { link, error } = await resolveGuestToken(admin, token);
  if (error) throw new HTTPException(500, { message: error, cause: 'guest_lookup' });
  if (!link) return fail(c, 404, 'not_found', 'This link is not valid.');
  return c.json(await loadGuestPayload(admin, link));
});

const GUEST_FEEDBACK_ERRORS: Record<string, [number, string]> = {
  GL001: [404, 'invalid_link'],
  GL002: [410, 'link_ended'],
  GL003: [409, 'already_received'],
  GL004: [409, 'not_complete'],
  GL005: [400, 'invalid_feedback'],
};

app.post('/guest/:token/feedback', async (c) => {
  guestHeaders(c);
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const rating = Number(body.rating);
  const comment = typeof body.comment === 'string' ? body.comment : null;

  const { data, error } = await admin.rpc('guest_feedback_submit', {
    p_token: c.req.param('token'),
    p_rating: Number.isFinite(rating) ? rating : null,
    p_comment: comment,
  });
  if (error) {
    const mapped = GUEST_FEEDBACK_ERRORS[error.code] ?? [500, 'feedback_failed'];
    if (mapped[0] === 500) {
      throw new HTTPException(500, { message: error.message, cause: 'guest_feedback' });
    }
    return fail(c, mapped[0], mapped[1], error.message);
  }

  return c.json({ ok: true, submittedAt: (data as { submittedAt?: string } | null)?.submittedAt ?? null }, 201);
});

// Desk read of guest feedback. The page writes it; support answers from it.
app.get('/guest-feedback', async (c) => {
  const { profile } = await session(c);
  if (!isDeskRole(profile.role)) {
    return fail(c, 403, 'desk_only', 'Only the Gabfix desk can read guest feedback.');
  }

  const limit = Math.min(Number(c.req.query('limit') ?? 100) || 100, 200);
  const { data, error } = await admin
    .from('booking_feedback')
    .select('id, booking_id, rating, comment, created_at, bookings(reference, customer_name, status, scheduled_start)')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw new HTTPException(500, { message: error.message, cause: 'guest_feedback_read' });

  const rows = (data ?? []) as unknown as {
    id: string;
    booking_id: string;
    rating: number;
    comment: string | null;
    created_at: string;
    bookings:
      | { reference: string; customer_name: string | null; status: string; scheduled_start: string }
      | null;
  }[];

  return c.json({
    feedback: rows.map((row) => ({
      id: row.id,
      bookingId: row.booking_id,
      reference: row.bookings?.reference ?? null,
      customerName: row.bookings?.customer_name ?? null,
      bookingStatus: row.bookings?.status ?? null,
      serviceDate: row.bookings?.scheduled_start ?? null,
      rating: row.rating,
      comment: row.comment,
      submittedAt: row.created_at,
    })),
  });
});

type BookingItemOptionInput = { optionId?: unknown; quantity?: unknown };
type BookingItemInput = { serviceId?: unknown; quantity?: unknown; options?: unknown };

/** One `booking_items` row the booking will hold. Item lines carry the option; plain lines do not. */
type BookingLine = {
  optionId: string | null;
  optionName: string | null;
  quantity: number;
  price: number;
  durationMinutes: number;
};

type BookingServiceRow = BookableService & {
  slug: string;
  pricing_type: string;
  price: number | string;
  active: boolean;
};

type ServiceOptionBookingRow = {
  id: string;
  service_id: string;
  name: string;
  price: number | string;
  duration_minutes: number;
  max_quantity: number;
  active: boolean;
  group_name?: string | null;
};

type ExtraCfg = {
  id: string;
  name: string;
  description?: string;
  icon?: string;
  minutes: number;
  price: number;
  active?: boolean;
  included?: string[];
  notIncluded?: string[];
};

// S-1: staff who can create bookings in the desk (the same roles the RLS
// `create_bookings` capability allows). They can book for a customer, including
// an offline customer profile (no auth user) for people who do not have the app.
const BOOKING_CREATE_ROLES = new Set(['admin', 'manager', 'customer_relations', 'sales_operator']);

app.post('/bookings', async (c) => {
  const { profile } = await session(c);

  let body: Record<string, unknown>;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 400, 'invalid_json', 'Send a JSON body.');
  }

  const staffBooking = BOOKING_CREATE_ROLES.has(profile.role);
  let customerId: string;
  // Contact details frozen on the booking row, so Approvals and the desk show the
  // customer without a profile join (bookings.customer_name / customer_phone).
  let customerName = '';
  let customerPhone: string | null = null;
  if (staffBooking) {
    // Pick an existing customer, or find/create one from a name and phone.
    const requestedCustomerId = typeof body.customerId === 'string' ? body.customerId.trim() : '';
    if (requestedCustomerId) {
      if (!UUID_PATTERN.test(requestedCustomerId)) {
        return fail(c, 400, 'customer_required', 'Choose a customer.');
      }
      const { data: existing, error: existingError } = await admin
        .from('profiles')
        .select('id, role, status, full_name, phone')
        .eq('id', requestedCustomerId)
        .maybeSingle();
      if (existingError) throw new HTTPException(500, { message: existingError.message, cause: 'customer_read' });
      if (!existing || existing.role !== 'customer' || existing.status !== 'active') {
        return fail(c, 400, 'customer_required', 'Choose an active customer.');
      }
      customerId = existing.id;
      customerName = existing.full_name ?? '';
      customerPhone = existing.phone ?? null;
    } else {
      const nameInput = typeof body.customerName === 'string' ? body.customerName.trim() : '';
      const phone = normalizePhone(body.customerPhone);
      if (nameInput.length < 2 || !phone) {
        return fail(c, 400, 'customer_required', 'Choose a customer or send a name and phone.');
      }
      const { data: byPhone, error: phoneError } = await admin
        .from('profiles')
        .select('id, role, status, full_name, phone')
        .eq('phone', phone)
        .maybeSingle();
      if (phoneError) throw new HTTPException(500, { message: phoneError.message, cause: 'customer_read' });
      if (byPhone) {
        if (byPhone.role !== 'customer' || byPhone.status !== 'active') {
          return fail(c, 400, 'customer_required', 'That phone belongs to a staff account.');
        }
        customerId = byPhone.id;
        customerName = byPhone.full_name ?? '';
        customerPhone = byPhone.phone ?? phone;
      } else {
        const { data: createdCustomer, error: customerError } = await admin
          .from('profiles')
          .insert({ full_name: nameInput, phone, role: 'customer' })
          .select('id')
          .single();
        if (customerError || !createdCustomer) {
          throw new HTTPException(500, {
            message: customerError?.message ?? 'Could not create the customer.',
            cause: 'customer_insert',
          });
        }
        customerId = createdCustomer.id;
        customerName = nameInput;
        customerPhone = phone;
      }
    }
  } else {
    if (profile.role !== 'customer') {
      return fail(c, 403, 'customer_only', 'Staff bookings are created from the operations app.');
    }
    const gate = phoneGate(c, profile);
    if (gate) return gate;
    customerId = profile.id;
    customerName = profile.full_name ?? '';
    customerPhone = profile.phone ?? null;
  }

  const location = (body.location ?? {}) as Record<string, unknown>;
  const schedule = (body.schedule ?? {}) as Record<string, unknown>;
  const addressId =
    typeof body.addressId === 'string'
      ? body.addressId
      : typeof location.addressId === 'string'
        ? location.addressId
        : '';
  const startRaw =
    typeof body.scheduledStart === 'string'
      ? body.scheduledStart
      : typeof schedule.dateISO === 'string' && typeof schedule.startTime === 'string'
        ? `${schedule.dateISO}T${schedule.startTime}:00+03:00`
        : null;
  const scheduledStart = startRaw ? new Date(startRaw) : null;
  const items = Array.isArray(body.items)
    ? (body.items as BookingItemInput[])
    : typeof body.serviceSlug === 'string'
      ? [{ serviceId: body.serviceSlug, quantity: 1 }]
      : [];

  if (!scheduledStart || Number.isNaN(scheduledStart.getTime())) {
    return fail(c, 400, 'time_required', 'Choose a valid start time.');
  }
  if (scheduledStart.getTime() <= Date.now()) {
    return fail(c, 400, 'time_in_past', 'Choose a time in the future.');
  }
  if (items.length === 0) return fail(c, 400, 'items_required', 'Choose at least one service.');

  // The app keeps saved addresses on the device until P24, so the id it sends is
  // usually not an `addresses` row ("home", "addr-…", a bundled place). Accept a
  // real row when it is the customer's, otherwise store what they typed.
  const addressUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(addressId)
    ? addressId
    : null;
  let resolvedAddressId: string | null = null;
  if (addressUuid) {
    const { data: address } = await admin
      .from('addresses')
      .select('id, customer_id')
      .eq('id', addressUuid)
      .maybeSingle();
    if (address && address.customer_id === customerId) resolvedAddressId = address.id;
  }

  if (!resolvedAddressId) {
    const street = typeof location.street === 'string' ? location.street.trim() : '';
    if (street.length < 3) return fail(c, 400, 'address_required', 'Choose an address.');

    const area = typeof location.area === 'string' ? location.area.trim() || null : null;
    const { data: knownAddresses, error: addressesError } = await admin
      .from('addresses')
      .select('id, line1, area')
      .eq('customer_id', customerId);
    if (addressesError) throw new HTTPException(500, { message: addressesError.message, cause: 'addresses_read' });

    const reusable = (knownAddresses ?? []).find(
      (row) => row.line1 === street && (row.area ?? null) === area,
    );

    if (reusable) {
      resolvedAddressId = reusable.id;
      // A reused address still follows a moved pin, so tracking aims at the right spot.
      if (typeof location.lat === 'number' && typeof location.lng === 'number') {
        await admin
          .from('addresses')
          .update({ latitude: location.lat, longitude: location.lng })
          .eq('id', reusable.id)
          .eq('customer_id', customerId);
      }
    } else {
      const propertyType = typeof location.propertyType === 'string' ? location.propertyType : '';
      const { data: created, error: addressError } = await admin
        .from('addresses')
        .insert({
          customer_id: customerId,
          label: propertyType === 'office' ? 'Office' : 'Home',
          line1: street,
          line2: typeof location.landmark === 'string' ? location.landmark.trim() || null : null,
          area,
          latitude: typeof location.lat === 'number' ? location.lat : null,
          longitude: typeof location.lng === 'number' ? location.lng : null,
          notes: typeof location.access === 'string' ? location.access.trim() || null : null,
        })
        .select('id')
        .single();
      if (addressError || !created) {
        throw new HTTPException(500, {
          message: addressError?.message ?? 'Could not save the address.',
          cause: 'address_insert',
        });
      }
      resolvedAddressId = created.id;
    }
  }

  const refs = items.map((item) => String(item.serviceId ?? '')).filter(Boolean);
  const looksLikeUuid = (value: string) => /^[0-9a-f-]{36}$/i.test(value);
  const uuidRefs = refs.filter(looksLikeUuid);
  const slugRefs = refs.filter((value) => !looksLikeUuid(value));

  const [{ data: byUuid, error: uuidError }, { data: bySlug, error: slugError }] = await Promise.all([
    uuidRefs.length
      ? admin.from('services').select('id, category_id, slug, pricing_type, price, duration_minutes, active, booking_mode, express_percent').in('id', uuidRefs)
      : Promise.resolve({ data: [], error: null }),
    slugRefs.length
      ? admin.from('services').select('id, category_id, slug, pricing_type, price, duration_minutes, active, booking_mode, express_percent').in('slug', slugRefs)
      : Promise.resolve({ data: [], error: null }),
  ]);
  const servicesError = uuidError ?? slugError;
  if (servicesError) throw new HTTPException(500, { message: servicesError.message, cause: 'services_read' });

  const byId = new Map([...(byUuid ?? []), ...(bySlug ?? [])].map((row) => [row.id, row]));
  const byKey = new Map([...(byUuid ?? []), ...(bySlug ?? [])].flatMap((row) => [[row.id, row], [row.slug, row]]));

  const lineServices = items
    .map((item) => byId.get(String(item.serviceId ?? '')) ?? byKey.get(String(item.serviceId ?? '')) ?? null)
    .filter((row): row is NonNullable<typeof row> => row !== null)
    .map((row) => row as BookingServiceRow);
  if (lineServices.length !== items.length || lineServices.some((service) => service.active !== true)) {
    return fail(c, 400, 'service_unavailable', 'One of those services is no longer available.');
  }

  // Items only apply to fixed services (D-P6). Load the active items once for
  // every fixed service on the booking.
  const fixedServiceIds = [
    ...new Set(
      items
        .map((item, index) => lineServices[index])
        .filter((service) => service.pricing_type === 'fixed')
        .map((service) => service.id),
    ),
  ];
  const { data: optionRows, error: optionsError } = fixedServiceIds.length
    ? await admin
        .from('service_options')
        .select('id, service_id, name, price, duration_minutes, max_quantity, active, group_name')
        .in('service_id', fixedServiceIds)
        .eq('active', true)
    : { data: [], error: null };
  if (optionsError) {
    throw new HTTPException(500, { message: optionsError.message, cause: 'options_read' });
  }
  const activeOptionsByService = new Map<string, ServiceOptionBookingRow[]>();
  for (const row of (optionRows ?? []) as ServiceOptionBookingRow[]) {
    const list = activeOptionsByService.get(row.service_id) ?? [];
    list.push(row);
    activeOptionsByService.set(row.service_id, list);
  }

  const serviceIds = lineServices.map((service) => service.id);
  const categoryIds = [...new Set(lineServices.map((service) => service.category_id))];
  const defs = await currentDefinitions(serviceIds, categoryIds);
  const formFor = (service: BookableService) =>
    defs.service.get(service.id) ?? defs.category.get(service.category_id) ?? defs.fallback ?? null;
  const earlyAnswers = ((body.scope as { answers?: Record<string, unknown> } | undefined)?.answers ?? {}) as Answers;
  const answers = earlyAnswers;
  const stage1 = (body.details ?? {}) as Record<string, unknown>;
  const schemaOf = (service: BookableService) => (formFor(service)?.schema ?? {}) as Schema;
  const quoted = lineServices.some(
    (s) => s.pricing_type === 'quote' || needsQuote(schemaOf(s), answers));
  const pickupBooking = lineServices[0]?.booking_mode === 'pickup';
  const hourly = !quoted && lineServices[0]!.pricing_type === 'hourly';
  const crew = hourlyChoice(stage1);
  if (hourly && !staffBooking && stage1.hoursConfirmed !== true) {
    return fail(c, 409, 'update_required', 'Update the Gabfix app to book this service.');
  }

  type ResolvedEntry = { service: BookingServiceRow; quantity: number; lines: BookingLine[] };
  const resolved: ResolvedEntry[] = [];
  for (let index = 0; index < items.length; index += 1) {
    const input = items[index]!;
    const service = lineServices[index]!;
    const serviceOptions = service.pricing_type === 'fixed'
      ? (activeOptionsByService.get(service.id) ?? [])
      : [];

    if (serviceOptions.length > 0 && !quoted) {
      // D-P1/D-P5: an item-based service needs `options`; an older app sends
      // none, and must update before it can book this service.
      if (!Array.isArray(input.options) || input.options.length === 0) {
        return fail(c, 409, 'items_required', 'Update the Gabfix app to book this service.');
      }
      const optionsByUuid = new Map(serviceOptions.map((option) => [option.id, option]));
      const lines: BookingLine[] = [];
      const pickedIds = new Set<string>();
      for (const raw of input.options as unknown[]) {
        const optionInput = (raw && typeof raw === 'object' ? raw : {}) as BookingItemOptionInput;
        const optionId = typeof optionInput.optionId === 'string' ? optionInput.optionId.trim() : '';
        const option = optionId ? optionsByUuid.get(optionId) : undefined;
        if (!option) {
          return fail(c, 400, 'item_invalid', 'That item is not available for this service.');
        }
        if (pickedIds.has(option.id)) {
          return fail(c, 400, 'item_invalid', 'Each item can be picked once.');
        }
        pickedIds.add(option.id);
        const picked = Number(optionInput.quantity ?? 1);
        if (!Number.isInteger(picked) || picked < 1 || picked > option.max_quantity) {
          return fail(
            c,
            400,
            'item_invalid',
            `Pick a whole number of ${option.name} from 1 to ${option.max_quantity}.`,
          );
        }
        const optionName = option.group_name
          ? `${option.name} (${option.group_name})`
          : option.name;
        lines.push({
          optionId: option.id,
          optionName,
          quantity: picked,
          price: money(option.price),
          durationMinutes: Number(option.duration_minutes) || 60,
        });
      }
      if (!staffBooking && invalidPick(schemaOf(service), answers, [...pickedIds])) {
        return fail(c, 400, 'item_invalid', 'Check the items you picked.');
      }
      const expressPercent = Number(service.express_percent ?? 0);
      if (service.booking_mode === 'pickup' && stage1.express === true && expressPercent > 0) {
        const itemsTotal = lines.reduce((sum, line) => sum + line.price * line.quantity, 0);
        lines.push({
          optionId: null,
          optionName: `Express same day (+${expressPercent}%)`,
          quantity: 1,
          price: Math.round((itemsTotal * expressPercent) / 100),
          durationMinutes: 0,
        });
      }
      resolved.push({ service, quantity: 1, lines });
    } else if (serviceOptions.length > 0 && quoted) {
      // Quoted booking: keep a plain line at price 0 (desk will quote).
      resolved.push({
        service,
        quantity: 1,
        lines: [
          {
            optionId: null,
            optionName: null,
            quantity: 1,
            price: 0,
            durationMinutes: Number(service.duration_minutes) || 60,
          },
        ],
      });
    } else {
      // A service without active items keeps today's behaviour: service price x
      // quantity and the service duration.
      if (hourly) {
        resolved.push({
          service,
          quantity: 1,
          lines: [
            {
              optionId: null,
              optionName: null,
              quantity: 1,
              price: money(service.price) * crew.hours * crew.cleaners,
              durationMinutes: crew.hours * 60,
            },
          ],
        });
      } else {
        const quantity = Math.max(1, Math.min(10, Number(input.quantity ?? 1)));
        resolved.push({
          service,
          quantity,
          lines: [
            {
              optionId: null,
              optionName: null,
              quantity,
              price: money(service.price),
              durationMinutes: Number(service.duration_minutes) || 60,
            },
          ],
        });
      }
    }
  }

  let baseTotal = resolved.reduce(
    (sum, entry) =>
      sum + entry.lines.reduce((lineSum, line) => lineSum + line.price * line.quantity, 0),
    0,
  );
  const bookingLines = resolved.flatMap((entry) =>
    entry.lines.map((line) => ({ service: entry.service, line })),
  );
  const hasItemLines = bookingLines.some((entry) => entry.line.optionId !== null);

  const bookingCategoryIds = [...new Set(resolved.map((entry) => entry!.service.category_id))];
  const { data: liveCategories, error: liveCategoriesError } = await admin
    .from('categories')
    .select('id')
    .in('id', bookingCategoryIds)
    .eq('active', true);
  if (liveCategoriesError) {
    throw new HTTPException(500, { message: liveCategoriesError.message, cause: 'categories_read' });
  }
  if ((liveCategories ?? []).length !== bookingCategoryIds.length) {
    return fail(c, 400, 'service_unavailable', 'One of those services is no longer available.');
  }

  let total = baseTotal;


  const promoCode = typeof body.promoCode === 'string' ? body.promoCode.trim().toUpperCase() : '';
  const referralCode = typeof body.referralCode === 'string' ? body.referralCode.trim().toUpperCase() : '';
  let promoResult: { valid: boolean; code: string | null; title: string | null; discount: number; reason: string } | null = null;

  if (referralCode) {
    await admin.rpc('referral_claim', {
      p_code: referralCode,
      p_customer: customerId,
    });
  }
  const key = c.req.header('Idempotency-Key');
  if (key) {
    const { data: replay } = await admin
      .from('idempotency_keys')
      .select('status, response')
      .eq('user_id', customerId)
      .eq('key', key)
      .maybeSingle();
    if (replay) return c.json(replay.response, replay.status as 200);
  }

  const mediaItems = Array.isArray(body.media) ? (body.media as MediaInput[]) : [];
  const mediaError = mediaItems.length > 0 ? mediaInputError(mediaItems) : null;
  if (mediaError) return fail(c, 400, 'invalid_media', mediaError);
  // (F32) Only permit file uploads when the product has an associated job-detail form;
  // otherwise the desk has nowhere to attach them, so the API rejects the request with
  // `invalid_media`. Resolved with the same service → category → default order the
  // rest of the booking uses.
  if (mediaItems.length > 0) {
    const attached = resolved[0]!.service;
    const mediaSchema =
      (await effectiveFormDefinition(attached.id, attached.category_id))?.schema ?? null;
    if (!mediaSchema) {
      return fail(c, 400, 'invalid_media', 'This service has no questions. Upload the pictures after the booking is confirmed.');
    }
  }

  // Anything priced as hourly or by quote arrives as a request: the desk confirms the
  // slot while it prices the job, so the customer is not held to lead time.
  // Crew availability is a dispatch concern, so every open hour from 07:00 can be
  // booked even if no technician is free; only a past start is refused above.

  // The first service names the booking for promo scope and receipts.
  const primaryService = resolved[0]!.service;

  // A chosen option in a choose-one question with a price replaces the service price
  // (fixed services priced by the service itself, not by items).
  if (!quoted && earlyAnswers && Object.keys(earlyAnswers).length > 0) {
    let optionAdditions = 0;
    for (const entry of resolved) {
      const service = entry.service;
      if (service.pricing_type !== 'fixed') continue;
      const definition = formFor(service as BookableService);
      if (!definition) continue;
      // A chosen choose-one option with a price replaces the service price.
      if (!entry.lines.some((line) => line.optionId !== null)) {
        const override = optionPriceOverride(definition, earlyAnswers);
        if (override !== undefined) {
          for (const line of entry.lines) line.price = override;
        }
      }
      // Chosen choose-many options add their prices to the final price.
      optionAdditions += multiselectPrice(definition, earlyAnswers);
    }
    const nextBaseTotal =
      resolved.reduce(
        (sum, entry) =>
          sum + entry.lines.reduce((lineSum, line) => lineSum + line.price * line.quantity, 0),
        0,
      ) + optionAdditions;
    total = total - baseTotal + nextBaseTotal;
    baseTotal = nextBaseTotal;
  }

  const techs = pickupBooking
    ? 1
    : technicianCount(
        (schemaOf(lineServices[0]!) as { booking?: { details?: { technicians?: { enabled?: boolean; max?: number } } } })
          .booking?.details?.technicians,
        stage1.technicians,
      );
  if (!quoted && !hourly) {
    for (const entry of resolved) for (const line of entry.lines) line.price *= techs;
  }
  baseTotal = resolved.reduce(
    (sum, entry) =>
      sum + entry.lines.reduce((lineSum, line) => lineSum + line.price * line.quantity, 0),
    0,
  );
  total = baseTotal;

  // One entry per distinct service: several item lines of the same service share
  // one form definition, one form snapshot and one set of add-ons (D-P9).
  const uniqueServices: BookingServiceRow[] = [];
  for (const entry of resolved) {
    if (!uniqueServices.some((service) => service.id === entry.service.id)) {
      uniqueServices.push(entry.service);
    }
  }

  const extrasFor = (service: BookableService): ExtraCfg[] =>
    (((formFor(service)?.schema as { booking?: { extras?: { items?: ExtraCfg[] } } } | null)
      ?.booking?.extras?.items ?? []) as ExtraCfg[]).filter((item) => item.active !== false);

  const addOnIds = Array.isArray(body.addOns)
    ? (body.addOns as unknown[]).filter((value): value is string => typeof value === 'string')
    : [];
  const allExtras = new Map<string, ExtraCfg>();
  const fixedExtras = new Map<string, ExtraCfg>();
  for (const service of uniqueServices) {
    for (const item of extrasFor(service)) {
      if (!allExtras.has(item.id)) allExtras.set(item.id, item);
      if (!quoted && service.pricing_type !== 'quote' && !fixedExtras.has(item.id)) {
        fixedExtras.set(item.id, item);
      }
    }
  }
  // Extras pricing is added for fixed-price services (G5), once per booking (D-P9).
  // Hourly and quote services stay unpriced until the desk quotes them, but their
  // extras are still frozen in the snapshot.
  const extrasTotal = addOnIds.reduce((sum, id) => sum + Number(fixedExtras.get(id)?.price ?? 0), 0);
  const extrasMinutes = addOnIds.reduce(
    (sum, id) => sum + (Number(fixedExtras.get(id)?.minutes) || 0),
    0,
  );
  total += extrasTotal;

  // Item bookings add every item duration x quantity plus the add-on minutes.
  // Bookings without items keep today's rule: the longest single service duration.
  const itemMinutes = bookingLines
    .filter((entry) => entry.line.optionId !== null)
    .reduce((sum, entry) => sum + entry.line.durationMinutes * entry.line.quantity, 0);
  const plainDurations = bookingLines
    .filter((entry) => entry.line.optionId === null)
    .map((entry) => entry.line.durationMinutes);
  const minutes = pickupBooking
    ? Number(lineServices[0]?.duration_minutes) || 60
    : hourly
      ? crew.hours * 60 + extrasMinutes
      : hasItemLines
        ? itemMinutes + (plainDurations.length ? Math.max(...plainDurations) : 0) + extrasMinutes
        : Math.max(...resolved.map((entry) => Number(entry!.service.duration_minutes) || 60));
  const scheduledEnd = new Date(scheduledStart.getTime() + minutes * 60_000);

  // P1 version negotiation: validate against the definition the client showed,
  // but only while it is still the current one for this service or category.
  const requestedDefinitionId =
    typeof (body.form as { definitionId?: unknown } | undefined)?.definitionId === 'string'
      ? (body.form as { definitionId: string }).definitionId
      : '';
  const scope = body.scope as { answers?: Record<string, unknown> } | undefined;
  let negotiatedForm: FormDefinition | null = null;
  if (scope?.answers && requestedDefinitionId) {
    const { data: definition, error: definitionError } = await admin
      .from('service_form_definitions')
      .select('id, service_id, category_id, version, schema, is_current')
      .eq('id', requestedDefinitionId)
      .maybeSingle();
    if (definitionError) {
      throw new HTTPException(500, { message: definitionError.message, cause: 'forms_read' });
    }
    const applies =
      definition &&
      definition.is_current === true &&
      (serviceIds.includes(definition.service_id ?? '') ||
        categoryIds.includes(definition.category_id ?? '') ||
        definition.is_default === true);
    if (!applies) {
      return fail(
        c,
        409,
        'form_version_stale',
        'These questions changed. Go back and check your answers.',
      );
    }
    negotiatedForm = definition as FormDefinition;
  }

  if (scope?.answers) {
    for (const [index, service] of uniqueServices.entries()) {
      const definition = index === 0 && negotiatedForm ? negotiatedForm : formFor(service);
      if (!definition) continue;
      const answerError = formAnswerError(definition, scope.answers);
      if (answerError) return fail(c, 400, 'invalid_form_answers', answerError);
    }
  }

  // F16: enforce the Stage 1 instructions rule the app enforces. Only an explicit `true`
  // requires the note, so a form that never set the flag keeps its old behaviour.
  const stage1Input = (body.details ?? {}) as Record<string, unknown>;
  const detailsForm = negotiatedForm ?? formFor(resolved[0]!.service);
  const detailsConfig = (
    detailsForm?.schema as
      | { booking?: { details?: { showInstructions?: boolean; instructionsRequired?: boolean } } }
      | null
      | undefined
  )?.booking?.details;
  if (
    detailsConfig?.showInstructions !== false &&
    detailsConfig?.instructionsRequired === true &&
    !String(stage1Input.instructions ?? '').trim()
  ) {
    return fail(c, 400, 'details_required', 'Tell us what the cleaner should know before booking.');
  }

  const { data: booking, error: bookingError } = await admin
    .from('bookings')
    .insert({
      customer_id: customerId,
      address_id: resolvedAddressId,
      source: staffBooking ? (profile.role === 'sales_operator' ? 'sales' : 'staff') : 'app',
      created_by: staffBooking ? profile.id : null,
      // Only a service that needs a quotation waits for the desk. Fixed-price
      // bookings are confirmed whoever creates them.
      status: quoted ? 'requested' : 'confirmed',
      customer_name: customerName || null,
      customer_phone: customerPhone,
      technicians_needed: hourly ? crew.cleaners : techs,
      billed_hours: hourly ? crew.hours : null,
      scheduled_start: scheduledStart.toISOString(),
      scheduled_end: scheduledEnd.toISOString(),
      total_price: quoted ? 0 : total,
      notes: typeof body.notes === 'string' ? body.notes.trim() || null : null,
    })
    .select('id, reference, status, scheduled_start, scheduled_end, total_price')
    .single();

  if (bookingError || !booking) {
    throw new HTTPException(500, { message: bookingError?.message ?? 'Booking failed', cause: 'booking_insert' });
  }

  const cleanup = async () => {
    await admin.from('bookings').delete().eq('id', booking.id);
  };

  const { error: itemsError } = await admin.from('booking_items').insert(
    bookingLines.map((entry) => ({
      booking_id: booking.id,
      service_id: entry.service.id,
      option_id: entry.line.optionId,
      option_name: entry.line.optionName,
      quantity: entry.line.quantity,
      price: entry.line.price,
    })),
  );
  if (itemsError) {
    await cleanup();
    throw new HTTPException(500, { message: itemsError.message, cause: 'items_insert' });
  }

  // Persist a snapshot per service so multi-item bookings keep every answer (G10).
  // Stage 1 details and extras are frozen at booking time (G5).
  const bodyForm = body.form as Record<string, unknown> | undefined;
  if (scope?.answers) {
    const visibleIds = new Set<string>();

    for (const [index, service] of uniqueServices.entries()) {
      const serverForm = index === 0 && negotiatedForm ? negotiatedForm : formFor(service);
      if (!serverForm) continue;

      // Visibility-aware answer filtering (G6): strip answers for hidden fields.
      const visible = visibleFields((serverForm.schema ?? {}) as Schema, scope.answers as Answers) as unknown as FormFieldDef[];
      visibleIds.clear();
      for (const f of visible) {
        if (f.id) visibleIds.add(f.id);
      }
      const cleanAnswers = Object.fromEntries(
        Object.entries(scope.answers).filter(([k]) => visibleIds.has(k)),
      );

      // Stage 1 details snapshot
      const stage1Details = (body.details ?? {}) as Record<string, unknown>;
      const detailsSnapshot = {
        frequency: [
          'once',
          'weekly',
          'severalPerWeek',
          'onceWeekly',
          'twiceWeekly',
          'threeTimesWeekly',
        ].includes(String(stage1Details.frequency))
          ? String(stage1Details.frequency)
          : 'once',
        materials: stage1Details.materials === true,
        instructions: typeof stage1Details.instructions === 'string'
          ? stage1Details.instructions.trim().slice(0, 300)
          : '',
        cleaners: Number.isFinite(Number(stage1Details.cleaners))
          ? Number(stage1Details.cleaners)
          : 1,
        hours: Number.isFinite(Number(stage1Details.hours))
          ? Number(stage1Details.hours)
          : null,
        technicians: techs,
      };

      // Stage 1 extras snapshot (frozen with name, minutes, price)
      const unknownExtra = addOnIds.find((id) => !allExtras.has(id));
      if (unknownExtra) {
        await cleanup();
        return fail(c, 400, 'invalid_extra', `That extra is no longer offered: ${unknownExtra}.`);
      }

      const extrasSnapshot = addOnIds.map((id) => {
        const e = allExtras.get(id)!;
        return {
          id: e.id,
          name: e.name,
          description: e.description ?? '',
          icon: e.icon ?? 'sparkles',
          minutes: e.minutes,
          price: e.price,
          included: e.included ?? [],
          notIncluded: e.notIncluded ?? [],
        };
      });

      const { error: snapshotError } = await admin.from('booking_form_snapshots').insert({
        booking_id: booking.id,
        service_id: service.id,
        form_definition_id: serverForm.id,
        form_version: serverForm.version,
        questions: serverForm.schema ?? {},
        answers: cleanAnswers,
        details: detailsSnapshot,
        extras: extrasSnapshot,
      });
      if (snapshotError) {
        await cleanup();
        throw new HTTPException(500, { message: snapshotError.message, cause: 'snapshot_insert' });
      }
    }
  } else if (bodyForm && Array.isArray(bodyForm.questions) && bodyForm.answers && typeof bodyForm.answers === 'object') {
    const { error: snapshotError } = await admin.from('booking_form_snapshots').insert({
      booking_id: booking.id,
      form_definition_id: typeof bodyForm.definitionId === 'string' ? bodyForm.definitionId : null,
      form_version: Number(bodyForm.version ?? 1),
      questions: bodyForm.questions,
      answers: bodyForm.answers,
    });
    if (snapshotError) {
      await cleanup();
      throw new HTTPException(500, { message: snapshotError.message, cause: 'snapshot_insert' });
    }
  }

  // Hourly and quote services arrive unpriced (total 0). Hold their code on the
  // booking and redeem it when the desk's quote is accepted, not at request time.
  if (promoCode && quoted) {
    const { data: spec, error: specError } = await admin
      .from('promo_codes')
      .select('id, code, title, scope, service_category, service_slugs, active, starts_at, expires_at, max_redemptions, per_customer_limit')
      .eq('code', promoCode)
      .maybeSingle();
    if (specError) {
      await cleanup();
      throw new HTTPException(500, { message: specError.message, cause: 'promo_read' });
    }
    const now = new Date();
    let reason = 'ok';
    if (!spec) reason = 'promo_invalid';
    else if (!spec.active) reason = 'promo_paused';
    else if (spec.starts_at && new Date(spec.starts_at) > now) reason = 'promo_not_started';
    else if (spec.expires_at && new Date(spec.expires_at) < now) reason = 'promo_expired';
    else if (!(await promoScopeMatches(spec, primaryService.slug))) reason = 'promo_wrong_service';
    if (reason === 'ok' && spec) {
      const [{ count: used }, { count: mine }] = await Promise.all([
        admin.from('promo_redemptions').select('id', { count: 'exact', head: true }).eq('promo_id', spec.id),
        admin.from('promo_redemptions').select('id', { count: 'exact', head: true }).eq('promo_id', spec.id).eq('customer_id', customerId),
      ]);
      if (spec.max_redemptions !== null && Number(spec.max_redemptions) > 0 && Number(used ?? 0) >= Number(spec.max_redemptions)) reason = 'promo_redeemed_out';
      else if (Number(spec.per_customer_limit) > 0 && Number(mine ?? 0) >= Number(spec.per_customer_limit)) reason = 'promo_per_customer';
    }
    if (reason !== 'ok') {
      await cleanup();
      return fail(c, 422, reason, 'That promo code cannot be used for this request.');
    }
    const { error: holdError } = await admin.from('bookings').update({ promo_code: promoCode }).eq('id', booking.id);
    if (holdError) {
      await cleanup();
      throw new HTTPException(500, { message: holdError.message, cause: 'promo_hold' });
    }
    promoResult = {
      valid: true,
      code: promoCode,
      title: spec?.title ?? null,
      discount: 0,
      reason: 'promo_pending_quote',
    };
  }

  if (promoCode && !quoted) {
    const { data: promo, error: promoError } = await admin.rpc('promo_apply', {
      p_code: promoCode,
      p_booking_id: booking.id,
      p_customer: customerId,
      p_service_slug: primaryService.slug,
    }).single();
    if (promoError) {
      await cleanup();
      throw new HTTPException(500, { message: promoError.message, cause: 'promo_apply' });
    }
    promoResult = promo
      ? {
          valid: !!promo.valid,
          code: promo.code ?? promoCode,
          title: promo.title ?? null,
          discount: Number(promo.discount ?? 0),
          reason: promo.reason ?? 'ok',
        }
      : null;
    if (!promoResult?.valid) {
      await cleanup();
      return fail(c, 422, promoResult?.reason ?? 'promo_invalid', promoResult?.reason ?? 'That promo code cannot be used.');
    }
    if (promoResult.discount > 0) {
      total = Math.max(0, total - promoResult.discount);
      await admin.from('bookings').update({ total_price: quoted ? 0 : total }).eq('id', booking.id);
    }
  }

  let uploads: Record<string, unknown>[] | undefined;
  if (mediaItems.length > 0) {
    const issued = await createMediaTargets(booking.id, customerId, mediaItems);
    if (issued.error) {
      await cleanup();
      throw new HTTPException(500, { message: issued.error, cause: 'media_target' });
    }
    uploads = issued.uploads;
  }

  // A quote request stores and reports 0 until the desk prices it.
  const responseTotal = quoted ? 0 : total;
  const response = {
    // The app shows and routes bookings by their reference, not the desk UUID.
    promoApply: promoResult,
    bookingId: booking.reference,
    ...(uploads ? { uploads } : {}),
    booking: {
      id: booking.id,
      reference: booking.reference,
      status: booking.status,
      scheduledStart: booking.scheduled_start,
      scheduledEnd: booking.scheduled_end,
      total: responseTotal,
    },
    priceBreakdown: {
      base: baseTotal,
      materials: 0,
      addOns: extrasTotal,
      frequencyDiscount: 0,
      promoDiscount: Number(promoResult?.discount ?? 0),
      vat: 0,
      total: responseTotal,
      minutes,
    },
  };

  if (key) {
    await admin.from('idempotency_keys').insert({
      user_id: customerId,
      key,
      method: 'POST',
      path: '/bookings',
      status: 201,
      response,
    });
  }

  return c.json(response, 201);
});

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The app refers to bookings by the reference it shows; the desk uses the UUID. */
async function bookingByReferenceOrId(bookingId: string) {
  const query = admin
    .from('bookings')
    .select('id, reference, customer_id, total_price, status, customer_name')
    .limit(1);
  const { data } = UUID_PATTERN.test(bookingId)
    ? await query.eq('id', bookingId).maybeSingle()
    : await query.eq('reference', bookingId.toUpperCase()).maybeSingle();
  return data;
}

const PAYMENT_METHODS = ['mtn_momo', 'airtel_money', 'visa_card', 'cash'];

/**
 * Records a deposit or balance payment against a booking. The client cannot insert
 * into `payments` (RLS only lets the assigned technician or a desk user), so the
 * endpoint re-checks ownership and writes with the service role. Without this the
 * money only lived in the phone's local storage and never reached the desk ledger.
 */
/**
 * P16: cancel a booking on the server, applying the 24-hour policy the CancelSheet
 * shows and recording the refund. Repeat-safe: a second call reports the outcome.
 */
app.post('/bookings/:id/cancel', async (c) => {
  const { db } = await session(c);
  const body = (await c.req.json().catch(() => ({}))) as { reason?: unknown };
  const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 200) : '';

  // The app holds the reference; the desk may hold the UUID. Both resolve here.
  const booking = await bookingByReferenceOrId(c.req.param('id'));
  if (!booking) return fail(c, 404, 'not_found', 'That booking was not found.');

  const { data, error } = await db.rpc('booking_cancel', {
    p_booking_id: booking.id,
    p_reason: reason,
  });
  if (error) {
    const message = error.message ?? '';
    if (message.includes('booking_not_found')) {
      return fail(c, 404, 'not_found', 'That booking was not found.');
    }
    if (message.includes('booking_forbidden')) {
      return fail(c, 403, 'forbidden', 'That booking belongs to another customer.');
    }
    if (message.includes('booking_not_cancellable')) {
      return fail(c, 409, 'not_cancellable', 'This booking can no longer be cancelled. Please contact the desk.');
    }
    throw new HTTPException(500, { message, cause: 'booking_cancel' });
  }

  const row = (Array.isArray(data) ? data[0] : data) as {
    booking_state?: string;
    refund_amount?: number | string;
    late_fee?: number | string;
    late_fee_due?: boolean;
    already_cancelled?: boolean;
  } | null;

  return c.json({
    cancelled: true,
    alreadyCancelled: !!row?.already_cancelled,
    booking: { id: booking.id, reference: booking.reference, status: row?.booking_state ?? 'cancelled' },
    refundAmount: money(row?.refund_amount),
    lateFee: money(row?.late_fee),
    /** True when nothing was paid digitally, so the fee sits on the account. */
    lateFeeDue: !!row?.late_fee_due,
  });
});

/**
 * P17: a customer asks for a different cleaner on a recurring plan. The desk decides, so
 * this endpoint only records the request and lets the notification trigger reach the desk.
 * The request covers every visit. A second request replaces the open one.
 */
app.post('/bookings/:id/cleaner-request', async (c) => {
  const { profile } = await session(c);
  const body = (await c.req.json().catch(() => ({}))) as {
    cleanerId?: unknown;
    cleanerName?: unknown;
    note?: unknown;
  };
  const cleanerRef = typeof body?.cleanerId === 'string' ? body.cleanerId.trim().slice(0, 80) : '';
  const cleanerName =
    typeof body?.cleanerName === 'string' ? body.cleanerName.trim().slice(0, 120) : '';
  const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 300) : '';

  const booking = await bookingByReferenceOrId(c.req.param('id'));
  if (!booking) return fail(c, 404, 'not_found', 'That booking was not found.');
  if (booking.customer_id !== profile.id) {
    return fail(c, 403, 'forbidden', 'That booking belongs to another customer.');
  }
  if (['completed', 'cancelled'].includes(booking.status)) {
    return fail(c, 409, 'not_changeable', 'This plan is closed. Contact the desk to start a new one.');
  }

  // Keep one open request per booking so the desk answers a single row.
  const { error: clearError } = await admin
    .from('cleaner_change_requests')
    .delete()
    .eq('booking_id', booking.id)
    .eq('status', 'pending');
  if (clearError) {
    throw new HTTPException(500, { message: clearError.message, cause: 'cleaner_request_clear' });
  }

  const { data, error } = await admin
    .from('cleaner_change_requests')
    .insert({
      booking_id: booking.id,
      customer_id: profile.id,
      preferred_cleaner_ref: cleanerRef || null,
      preferred_cleaner_name: cleanerName || null,
      note: note || null,
      scope: 'all_visits',
    })
    .select('id, status, scope, preferred_cleaner_ref, preferred_cleaner_name, created_at')
    .single();
  if (error || !data) {
    throw new HTTPException(500, {
      message: error?.message ?? 'Could not record the request.',
      cause: 'cleaner_request_insert',
    });
  }

  return c.json(
    {
      request: {
        id: data.id,
        status: data.status,
        scope: data.scope,
        preferredCleanerRef: data.preferred_cleaner_ref,
        preferredCleanerName: data.preferred_cleaner_name,
        createdAtISO: data.created_at,
      },
    },
    201,
  );
});

/** Withdraw the open cleaner request. Only the customer's own pending row is removed. */
app.delete('/bookings/:id/cleaner-request', async (c) => {
  const { profile } = await session(c);
  const booking = await bookingByReferenceOrId(c.req.param('id'));
  if (!booking) return fail(c, 404, 'not_found', 'That booking was not found.');
  if (booking.customer_id !== profile.id) {
    return fail(c, 403, 'forbidden', 'That booking belongs to another customer.');
  }

  const { error } = await admin
    .from('cleaner_change_requests')
    .delete()
    .eq('booking_id', booking.id)
    .eq('customer_id', profile.id)
    .eq('status', 'pending');
  if (error) {
    throw new HTTPException(500, { message: error.message, cause: 'cleaner_request_delete' });
  }

  return c.json({ withdrawn: true });
});

/**
 * P16: move a booking to a new date and time. The customer's sheet sends
 * `{ dateISO, startTime }`; the desk may send `{ scheduledStart }` as an ISO string.
 * Only a start that has already passed is refused: the new time is not held to
 * a technician's roster, and the booking keeps its deposit and its crew.
 */
app.patch('/bookings/:id/schedule', async (c) => {
  const { profile } = await session(c);
  const body = (await c.req.json().catch(() => ({}))) as {
    dateISO?: unknown;
    startTime?: unknown;
    scheduledStart?: unknown;
  };

  const iso =
    typeof body?.scheduledStart === 'string'
      ? body.scheduledStart
      : typeof body?.dateISO === 'string' && typeof body?.startTime === 'string'
        ? `${body.dateISO}T${body.startTime}:00+03:00`
        : '';
  const start = new Date(iso);
  if (!iso || Number.isNaN(start.getTime())) {
    return fail(c, 400, 'time_required', 'Choose a new date and time.');
  }
  if (start.getTime() <= Date.now()) {
    return fail(c, 409, 'time_too_soon', 'Choose a start time later than now.');
  }

  const booking = await bookingByReferenceOrId(c.req.param('id'));
  const isDesk = ['admin', 'manager', 'customer_relations'].includes(profile.role);
  if (!booking) return fail(c, 404, 'not_found', 'That booking was not found.');
  if (booking.customer_id !== profile.id && !isDesk) {
    return fail(c, 403, 'forbidden', 'That booking belongs to another customer.');
  }
  if (['on_the_way', 'in_progress', 'completed', 'cancelled'].includes(booking.status)) {
    return fail(c, 409, 'not_reschedulable', 'This booking can no longer be moved. Please contact the desk.');
  }

  const { data: current, error: readError } = await admin
    .from('bookings')
    .select('id, status, scheduled_start, scheduled_end')
    .eq('id', booking.id)
    .maybeSingle();
  if (readError) throw new HTTPException(500, { message: readError.message, cause: 'booking_read' });
  if (!current) return fail(c, 404, 'not_found', 'That booking was not found.');

  const durationMs = Math.max(
    Date.parse(current.scheduled_end) - Date.parse(current.scheduled_start),
    60 * 60_000,
  );
  const end = new Date(start.getTime() + durationMs);

  const { error: updateError } = await admin
    .from('bookings')
    .update({
      scheduled_start: start.toISOString(),
      scheduled_end: end.toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', booking.id);
  if (updateError) throw new HTTPException(500, { message: updateError.message, cause: 'booking_write' });

  await admin.from('booking_status_history').insert({
    booking_id: booking.id,
    from_status: current.status,
    to_status: current.status,
    changed_by: profile.id,
    note: `Rescheduled from ${current.scheduled_start} to ${start.toISOString()}`,
  });

  return c.json({
    booking: {
      id: booking.id,
      reference: booking.reference,
      scheduledStart: start.toISOString(),
      scheduledEnd: end.toISOString(),
    },
  });
});

app.post('/bookings/:id/payments', async (c) => {
  const { profile } = await session(c);
  const gate = phoneGate(c, profile);
  if (gate) return gate;
  if (!isDeskRole(profile.role)) {
    return fail(c, 403, 'forbidden', 'Only the desk can record a payment by hand.');
  }
  const body = (await c.req.json().catch(() => null)) as
    | { amount?: unknown; method?: unknown; kind?: unknown }
    | null;

  const amount = Math.round(Number(body?.amount));
  if (!Number.isFinite(amount) || amount <= 0) {
    return fail(c, 400, 'amount_required', 'Enter an amount greater than zero.');
  }
  const requestedMethod = typeof body?.method === 'string' ? body.method : '';
  if (!PAYMENT_METHODS.includes(requestedMethod)) {
    return fail(c, 400, 'invalid_method', 'Choose a supported payment method.');
  }
  const kind = body?.kind === 'balance' ? 'balance' : 'deposit';

  const booking = await bookingByReferenceOrId(c.req.param('id'));
  const isDesk = ['admin', 'manager', 'customer_relations'].includes(profile.role);
  if (!booking || (booking.customer_id !== profile.id && !isDesk)) {
    return fail(c, 404, 'not_found', 'That booking was not found.');
  }

  const { data: paymentRows, error: paymentsError } = await admin
    .from('payments')
    .select('id, booking_id, amount, method, status, provider, kind, provider_reference, paid_at')
    .eq('booking_id', booking.id);
  if (paymentsError) {
    throw new HTTPException(500, { message: paymentsError.message, cause: 'payments_read' });
  }

  const paid = (paymentRows ?? [])
    .filter((row) => row.status === 'paid')
    .reduce((sum, row) => sum + money(row.amount), 0);
  const total = money(booking.total_price);
  const balance = Math.max(total - paid, 0);

  if (balance <= 0) return fail(c, 409, 'already_paid', 'This booking is already settled.');
  if (amount > balance) {
    return fail(c, 400, 'amount_too_high', `The outstanding balance is UGX ${balance}.`);
  }

  const idempotencyKey = c.req.header('Idempotency-Key')?.trim() || null;
  if (idempotencyKey) {
    const prior = (paymentRows ?? []).find((row) => row.provider_reference === idempotencyKey);
    if (prior) {
      return c.json({
        payment: {
          id: prior.id,
          amount: money(prior.amount),
          method: prior.method,
          provider: prior.provider,
          paidAt: prior.paid_at,
        },
        kind: prior.kind ?? kind,
        paid,
        balance,
      });
    }
  }

  const { data: payment, error: insertError } = await admin
    .from('payments')
    .insert({
      booking_id: booking.id,
      amount,
      // The ledger enum is app/cash; the provider column keeps the exact method so the
      // desk can tell MTN, Airtel and Visa apart. The retry key lives in its own column.
      method: requestedMethod === 'cash' ? 'cash' : 'app',
      status: 'paid',
      provider: requestedMethod,
      kind,
      provider_reference: idempotencyKey,
      recorded_by: profile.id,
      paid_at: new Date().toISOString(),
    })
    .select('id, amount, method, provider, paid_at')
    .single();

  if (insertError || !payment) {
    throw new HTTPException(500, {
      message: insertError?.message ?? 'Payment failed',
      cause: 'payment_insert',
    });
  }

  return c.json(
    {
      payment: {
        id: payment.id,
        amount: money(payment.amount),
        method: payment.method,
        provider: payment.provider,
        paidAt: payment.paid_at,
      },
      kind,
      paid: paid + amount,
      balance: balance - amount,
    },
    201,
  );
});

/*
 * G1 — app payments go through a gateway adapter and settle only on a verified event.
 *
 * The app creates an intent, the adapter returns the provider reference, and the ledger
 * row is written by `payment_intent_settle()` when the provider says the money is in
 * (or the fake adapter approves instantly). A pending or failed attempt is therefore
 * recorded too, and a retried request with the same Idempotency-Key returns the first
 * intent instead of charging twice.
 */

const APP_PAYMENT_METHODS = ['mtn_momo', 'airtel_money', 'visa_card'];

const INTENT_COLUMNS =
  'id, booking_id, customer_id, created_by, amount, method, kind, status, provider, provider_reference, idempotency_key, failure_reason, payment_id, created_at, expires_at, settled_at, checkout_url';

type IntentRow = {
  id: string;
  booking_id: string;
  customer_id: string | null;
  created_by: string | null;
  amount: number | string;
  method: string;
  kind: string;
  status: string;
  provider: string;
  provider_reference: string;
  idempotency_key: string | null;
  failure_reason: string | null;
  payment_id: string | null;
  created_at: string;
  expires_at: string;
  settled_at: string | null;
  checkout_url: string | null;
};

/** Paid total and balance always come from settled payment rows, never a typed value. */
async function bookingMoney(bookingId: string, total: number) {
  const { data } = await admin
    .from('payments')
    .select('id, amount, method, provider, paid_at, kind')
    .eq('booking_id', bookingId)
    .eq('status', 'paid');
  const paid = (data ?? []).reduce((sum, row) => sum + money(row.amount), 0);
  return { rows: data ?? [], paid, balance: Math.max(total - paid, 0) };
}

/** The shape both the app and the desk read: intent state plus the current money. */
async function intentPayload(intent: IntentRow, total: number) {
  const { rows, paid, balance } = await bookingMoney(intent.booking_id, total);
  const payment = intent.payment_id ? rows.find((row) => row.id === intent.payment_id) ?? null : null;
  return {
    intent: {
      id: intent.id,
      status: intent.status,
      provider: intent.provider,
      providerReference: intent.provider_reference,
      amount: money(intent.amount),
      method: intent.method,
      kind: intent.kind,
      failureReason: intent.failure_reason,
      createdAt: intent.created_at,
      expiresAt: intent.expires_at,
      settledAt: intent.settled_at,
      checkoutUrl: intent.checkout_url,
    },
    payment: payment
      ? {
          id: payment.id,
          amount: money(payment.amount),
          method: payment.method,
          provider: payment.provider,
          kind: payment.kind,
          paidAt: payment.paid_at,
        }
      : null,
    paid,
    balance,
  };
}

async function bookingTotal(bookingId: string): Promise<number> {
  const { data } = await admin.from('bookings').select('total_price').eq('id', bookingId).maybeSingle();
  return money(data?.total_price);
}

/**
 * The single settlement path. It is replay-safe and refuses an amount that does not
 * match the intent, so a forged or duplicated callback cannot change what is owed.
 */
async function settleIntent(
  intent: IntentRow,
  providerReference: string,
  paidAt?: string,
): Promise<{ paid: number; balance: number; alreadySettled: boolean }> {
  const { data, error } = await admin.rpc('payment_intent_settle', {
    p_intent_id: intent.id,
    p_amount: money(intent.amount),
    p_provider_reference: providerReference,
    p_paid_at: paidAt ?? new Date().toISOString(),
  });
  if (error) {
    throw new HTTPException(error.code === '22023' ? 409 : 500, {
      message: error.message,
      cause: 'payment_settle',
    });
  }
  const row = (Array.isArray(data) ? data[0] : data) as
    | { paid: number | string; balance: number | string; already_settled: boolean }
    | undefined;
  return {
    paid: money(row?.paid),
    balance: money(row?.balance),
    alreadySettled: Boolean(row?.already_settled),
  };
}

/** Expires an intent whose provider prompt was never answered. */
async function expireIntentIfStale(intent: IntentRow): Promise<IntentRow> {
  // Only PawaPay may close a PawaPay payment; it can settle late.
  if (intent.status !== 'pending' || intent.provider === 'pawapay' ||
      new Date(intent.expires_at).getTime() > Date.now()) {
    return intent;
  }
  const { data } = await admin.rpc('payment_intent_fail', {
    p_intent_id: intent.id,
    p_reason: 'The payment prompt expired before it was approved.',
  });
  return (data as IntentRow | null) ?? intent;
}

const isDeskRole = (role: string) => ['admin', 'manager', 'customer_relations'].includes(role);

app.post('/bookings/:id/payments/intents', async (c) => {
  const { profile } = await session(c);
  const gate = phoneGate(c, profile);
  if (gate) return gate;
  const body = (await c.req.json().catch(() => null)) as
    | { amount?: unknown; method?: unknown; kind?: unknown; phone?: unknown }
    | null;

  const amount = Math.round(Number(body?.amount));
  if (!Number.isFinite(amount) || amount <= 0) {
    return fail(c, 400, 'amount_required', 'Enter an amount greater than zero.');
  }
  const method = typeof body?.method === 'string' ? body.method : '';
  if (!APP_PAYMENT_METHODS.includes(method)) {
    return fail(c, 400, 'invalid_method', 'Choose a mobile money or card payment.');
  }
  const kind = body?.kind === 'balance' ? 'balance' : 'deposit';
  const payerPhone = normalizePhone(body?.phone);

  const booking = await bookingByReferenceOrId(c.req.param('id'));
  if (!booking || (booking.customer_id !== profile.id && !isDeskRole(profile.role))) {
    return fail(c, 404, 'not_found', 'That booking was not found.');
  }

  const total = money(booking.total_price);

  // A retried request must get the attempt it already opened, even when that attempt
  // has just settled the booking. Reading the key after the balance check made the
  // app's own confirmation call fail with `already_paid`, so the customer saw the
  // failure screen for money the ledger had already taken.
  const idempotencyKey = c.req.header('Idempotency-Key')?.trim() || null;
  if (idempotencyKey) {
    const { data: prior } = await admin
      .from('payment_intents')
      .select(INTENT_COLUMNS)
      .eq('booking_id', booking.id)
      .eq('idempotency_key', idempotencyKey)
      .maybeSingle();
    if (prior) {
      const fresh = await expireIntentIfStale(prior as IntentRow);
      return c.json(await intentPayload(fresh, total), 201);
    }
  }

  // Never open a second prompt while one PawaPay deposit is still pending.
  const { data: open } = await admin.from('payment_intents').select(INTENT_COLUMNS)
    .eq('booking_id', booking.id).eq('provider', 'pawapay').eq('status', 'pending').maybeSingle();
  if (open) {
    const fresh = await refreshFromGateway(open as IntentRow);
    if (fresh.status === 'pending') return c.json(await intentPayload(fresh, total), 201);
  }

  const { balance } = await bookingMoney(booking.id, total);
  if (balance <= 0) return fail(c, 409, 'already_paid', 'This booking is already settled.');
  if (amount > balance) {
    return fail(c, 400, 'amount_too_high', `The outstanding balance is UGX ${balance}.`);
  }

  const gateway = getPaymentGateway();
  if (!gateway.supports(method)) {
    return fail(c, 503, 'method_unavailable', 'That payment method is not available yet.');
  }

  const intentId = crypto.randomUUID();
  const { data: created, error: insertError } = await admin
    .from('payment_intents')
    .insert({
      id: intentId,
      booking_id: booking.id,
      customer_id: booking.customer_id,
      created_by: profile.id,
      amount,
      method,
      kind,
      provider: gateway.name,
      // The adapter reference replaces this placeholder unless the gateway fails.
      provider_reference: intentId,
      idempotency_key: idempotencyKey,
    })
    .select(INTENT_COLUMNS)
    .single();
  if (insertError || !created) {
    throw new HTTPException(500, {
      message: insertError?.message ?? 'Could not start the payment',
      cause: 'payment_intent_insert',
    });
  }

  let start;
  try {
    const { data: customer } = await admin
      .from('profiles')
      .select('full_name, phone')
      .eq('id', booking.customer_id)
      .maybeSingle();
    start = await gateway.createIntent({
      intentId,
      bookingReference: booking.reference,
      amount,
      method,
      kind,
      customerName: customer?.full_name || booking.customer_name || null,
      phone: payerPhone || customer?.phone || null,
    });
  } catch (error) {
    await admin.rpc('payment_intent_fail', {
      p_intent_id: intentId,
      p_reason: 'The payment gateway could not be reached.',
    });
    throw new HTTPException(502, {
      message: error instanceof Error ? error.message : 'The payment gateway could not be reached.',
      cause: 'gateway_create',
    });
  }

  const { data: updated } = await admin
    .from('payment_intents')
    .update({ provider_reference: start.providerReference, checkout_url: start.checkoutUrl ?? null })
    .eq('id', intentId)
    .select(INTENT_COLUMNS)
    .single();
  let intent = (updated ?? created) as IntentRow;

  if (start.status === 'paid') {
    await settleIntent(intent, start.providerReference);
  } else if (start.status === 'failed') {
    await admin.rpc('payment_intent_fail', {
      p_intent_id: intentId,
      p_reason: start.reason ?? 'The provider declined the payment.',
    });
  }

  const { data: latest } = await admin
    .from('payment_intents')
    .select(INTENT_COLUMNS)
    .eq('id', intentId)
    .single();
  intent = (latest ?? intent) as IntentRow;

  return c.json({ ...(await intentPayload(intent, total)), instructions: start.instructions }, 201);
});

/**
 * Applies a provider's verdict to a still-open intent. Shared by the IPN route, the
 * polling route and the desk's Reconcile button, so all three settle the same way.
 */
async function applyGatewayEvent(row: IntentRow, event: GatewayEvent | null): Promise<IntentRow> {
  if (!event || row.status !== 'pending') return row;
  if (event.status === 'failed') {
    await admin.rpc('payment_intent_fail', {
      p_intent_id: row.id,
      p_reason: event.reason ?? 'The provider declined the payment.',
    });
  } else {
    if (Math.round(event.amount) !== money(row.amount)) {
      throw new HTTPException(409, {
        message: 'The provider amount does not match this payment.',
        cause: 'amount_mismatch',
      });
    }
    await settleIntent(row, event.providerReference, event.paidAt);
  }
  const { data } = await admin.from('payment_intents').select(INTENT_COLUMNS).eq('id', row.id).single();
  return (data ?? row) as IntentRow;
}

/** Asks the provider where a pending payment stands. A gateway outage leaves it pending. */
async function refreshFromGateway(intent: IntentRow): Promise<IntentRow> {
  if (intent.status !== 'pending') return intent;
  const gateway = getPaymentGateway();
  if (gateway.name !== intent.provider || !gateway.fetchStatus) return intent;
  try {
    return await applyGatewayEvent(intent, await gateway.fetchStatus(intent.provider_reference));
  } catch (error) {
    console.error('[payments] status refresh failed', intent.id, error);
    return intent;
  }
}

/** The app polls this while the provider prompt is open. */
app.get('/payments/intents/:id', async (c) => {
  const { profile } = await session(c);
  const { data: intent } = await admin
    .from('payment_intents')
    .select(INTENT_COLUMNS)
    .eq('id', c.req.param('id'))
    .maybeSingle();
  if (!intent) return fail(c, 404, 'not_found', 'That payment was not found.');
  if (intent.customer_id !== profile.id && !isDeskRole(profile.role)) {
    return fail(c, 404, 'not_found', 'That payment was not found.');
  }

  // Ask the provider before expiring: a customer who paid just before the 30-minute
  // deadline must not be marked failed.
  const fresh = await expireIntentIfStale(await refreshFromGateway(intent as IntentRow));
  return c.json(await intentPayload(fresh, await bookingTotal(fresh.booking_id)));
});

/**
 * Provider callback. Public route: the signature is the credential. Settlement is
 * idempotent, so a provider that retries the same callback writes one payment row.
 */
app.post('/payments/webhook', async (c) => {
  const rawBody = await c.req.text();
  const gateway = getPaymentGateway();
  const event = await gateway.verifyEvent(rawBody, c.req.raw.headers);
  if (!event) {
    return fail(c, 401, 'invalid_signature', 'The gateway signature did not verify.');
  }

  const { data: intent, error } = await admin
    .from('payment_intents')
    .select(INTENT_COLUMNS)
    .eq('provider', gateway.name)
    .eq('provider_reference', event.providerReference)
    .maybeSingle();
  if (error) throw new HTTPException(500, { message: error.message, cause: 'intent_read' });
  if (!intent) return fail(c, 404, 'unknown_reference', 'That payment reference is not open.');

  const row = intent as IntentRow;
  if (row.status === 'paid') {
    // A retried callback is acknowledged without writing a second payment row.
    return c.json({ ok: true, status: 'paid', replayed: true, ...(await intentPayload(row, await bookingTotal(row.booking_id))) });
  }

  if (event.status === 'failed') {
    await admin.rpc('payment_intent_fail', {
      p_intent_id: row.id,
      p_reason: event.reason ?? 'The provider declined the payment.',
    });
    return c.json({ ok: true, status: 'failed' });
  }

  if (Math.round(event.amount) !== money(row.amount)) {
    return fail(c, 400, 'amount_mismatch', 'The provider amount does not match this payment.');
  }

  const settled = await settleIntent(row, event.providerReference, event.paidAt);
  const { data: after } = await admin
    .from('payment_intents')
    .select(INTENT_COLUMNS)
    .eq('id', row.id)
    .single();
  return c.json({
    ok: true,
    status: 'paid',
    ...settled,
    ...(await intentPayload((after ?? row) as IntentRow, await bookingTotal(row.booking_id))),
  });
});

app.post('/payments/pawapay/callback', async (c) => {
  const body = (await c.req.json().catch(() => null)) as { depositId?: unknown } | null;
  const depositId = typeof body?.depositId === 'string' ? body.depositId : '';
  if (!UUID_PATTERN.test(depositId)) return c.json({ ok: true });
  try {
    const { data, error } = await admin.from('payment_intents').select(INTENT_COLUMNS)
      .eq('provider', 'pawapay').eq('provider_reference', depositId).maybeSingle();
    if (error) throw error;
    if (data) {
      const row = data as IntentRow;
      const gateway = getPaymentGateway();
      if (row.status === 'pending' && gateway.name === 'pawapay' && gateway.fetchStatus) {
        await applyGatewayEvent(row, await gateway.fetchStatus(depositId));
      }
    }
    return c.json({ ok: true });
  } catch (error) {
    console.error('[payments] pawapay callback failed', depositId, error);
    return c.json({ ok: false }, 500); // PawaPay retries
  }
});

async function syncRefund(refundId: string): Promise<string> {
  const state = await refundState(pawaPayConfig(), refundId);
  if (state === 'open') return 'pending';
  const { error } = await admin.from('refunds')
    .update({ status: state, refunded_at: state === 'refunded' ? new Date().toISOString() : null })
    .eq('provider', 'pawapay').eq('provider_reference', refundId).eq('status', 'pending');
  if (error) throw error;
  return state;
}

app.post('/payments/pawapay/refund-callback', async (c) => {
  const body = (await c.req.json().catch(() => null)) as { refundId?: unknown } | null;
  const refundId = typeof body?.refundId === 'string' ? body.refundId : '';
  if (!UUID_PATTERN.test(refundId)) return c.json({ ok: true });
  try {
    const { data } = await admin.from('refunds').select('id')
      .eq('provider', 'pawapay').eq('provider_reference', refundId).maybeSingle();
    if (data) await syncRefund(refundId);
    return c.json({ ok: true });
  } catch (error) {
    console.error('[payments] pawapay refund callback failed', refundId, error);
    return c.json({ ok: false }, 500);
  }
});

app.post('/refunds/:id/send', async (c) => {
  const { profile } = await session(c);
  if (!isDeskRole(profile.role)) return fail(c, 403, 'forbidden', 'Only the desk can send a refund.');

  const { data: refund } = await admin.from('refunds')
    .select('id, booking_id, amount, status, provider_reference')
    .eq('id', c.req.param('id')).maybeSingle();
  if (!refund) return fail(c, 404, 'not_found', 'That refund was not found.');
  if (refund.status === 'refunded') return c.json({ status: 'refunded' });
  if (refund.status === 'pending' && refund.provider_reference) {
    return c.json({ status: await syncRefund(refund.provider_reference) });
  }

  const { data: deposits, error: depositsError } = await admin.from('payment_intents')
    .select('provider_reference, payment_id, amount')
    .eq('booking_id', refund.booking_id).eq('provider', 'pawapay').eq('status', 'paid');
  const { data: used, error: usedError } = await admin.from('refunds').select('payment_id, amount')
    .eq('booking_id', refund.booking_id).neq('id', refund.id).neq('status', 'failed')
    .not('provider_reference', 'is', null);
  if (depositsError || usedError) return fail(c, 500, 'refund_read', 'Could not check earlier refunds.');

  const deposit = (deposits ?? [])
    .map((d) => ({
      ...d,
      left: money(d.amount) - (used ?? []).filter((u) => u.payment_id === d.payment_id)
        .reduce((sum, u) => sum + money(u.amount), 0),
    }))
    .filter((d) => d.left > 0)
    .sort((a, b) => b.left - a.left)[0];
  if (!deposit) return fail(c, 409, 'no_deposit', 'There is no PawaPay payment left to refund.');

  const config = pawaPayConfig();
  const wanted = money(refund.amount);
  const amount = Math.min(wanted, deposit.left);
  const refundId = crypto.randomUUID();

  // Save the id before calling PawaPay; the filters stop two clicks sending twice.
  let claim = admin.from('refunds')
    .update({ provider: 'pawapay', provider_reference: refundId, payment_id: deposit.payment_id, amount, status: 'pending' })
    .eq('id', refund.id).eq('status', refund.status);
  claim = refund.provider_reference
    ? claim.eq('provider_reference', refund.provider_reference)
    : claim.is('provider_reference', null);
  const { data: claimed } = await claim.select('id').maybeSingle();
  if (!claimed) return fail(c, 409, 'refund_busy', 'This refund is already being sent.');

  if (wanted > amount) {
    const { error } = await admin.from('refunds').insert({
      booking_id: refund.booking_id, amount: wanted - amount, method: 'app',
      reason: `Remainder of refund ${refund.id}`, status: 'pending',
    });
    if (error) console.error('[payments] refund remainder not saved', refund.id, wanted - amount, error);
  }

  const result = await initiateRefund(config, refundId, deposit.provider_reference, amount);
  if (result === 'rejected') await admin.from('refunds').update({ status: 'failed' }).eq('id', refund.id);
  return c.json({ status: result === 'rejected' ? 'failed' : 'pending', amount, remaining: wanted - amount }, 202);
});

/** Desk only: ask the provider again and apply the answer. Backs the Reconcile button. */
app.post('/payments/intents/:id/reconcile', async (c) => {
  const { profile } = await session(c);
  if (!isDeskRole(profile.role)) return fail(c, 403, 'forbidden', 'Only the desk can reconcile a payment.');
  const { data: intent } = await admin.from('payment_intents').select(INTENT_COLUMNS)
    .eq('id', c.req.param('id')).maybeSingle();
  if (!intent) return fail(c, 404, 'not_found', 'That payment was not found.');
  const fresh = await refreshFromGateway(intent as IntentRow);
  return c.json(await intentPayload(fresh, await bookingTotal(fresh.booking_id)));
});

// W3 media contract: issue targets, complete, refresh and delete booking media.
app.post('/bookings/:id/media/targets', async (c) => {
  const { profile, booking } = await mediaBookingAccess(c, c.req.param('id'));
  const body = (await c.req.json().catch(() => null)) as { items?: unknown } | null;
  const items = Array.isArray(body?.items) ? (body!.items as MediaInput[]) : [];
  if (items.length === 0) return fail(c, 400, 'media_required', 'Attach at least one photo or video.');

  const error = mediaInputError(items);
  if (error) return fail(c, 400, 'invalid_media', error);

  const { data: existing, error: countError } = await admin
    .from('booking_media')
    .select('id')
    .eq('booking_id', booking.id);
  if (countError) throw new HTTPException(500, { message: countError.message, cause: 'media_read' });
  if ((existing?.length ?? 0) + items.length > MAX_MEDIA_ITEMS) {
    return fail(c, 400, 'invalid_media', `Add at most ${MAX_MEDIA_ITEMS} photos or videos.`);
  }

  const issued = await createMediaTargets(booking.id, profile.id, items);
  if (issued.error) throw new HTTPException(500, { message: issued.error, cause: 'media_target' });
  return c.json({ uploads: issued.uploads }, 201);
});

app.post('/bookings/:id/media/:mediaId/complete', async (c) => {
  const { booking } = await mediaBookingAccess(c, c.req.param('id'));
  const mediaId = c.req.param('mediaId');

  const { data: media, error } = await admin
    .from('booking_media')
    .select('id, booking_id, storage_path, status')
    .eq('id', mediaId)
    .eq('booking_id', booking.id)
    .maybeSingle();
  if (error) throw new HTTPException(500, { message: error.message, cause: 'media_read' });
  if (!media) return fail(c, 404, 'not_found', 'That attachment was not found.');
  if (media.status === 'uploaded') return c.json({ media });

  const fileName = media.storage_path.split('/').pop() ?? '';
  const { data: objects, error: listError } = await admin.storage
    .from(MEDIA_BUCKET)
    .list(booking.id, { limit: 100 });
  if (listError) throw new HTTPException(500, { message: listError.message, cause: 'media_list' });
  if (!(objects ?? []).some((object) => object.name === fileName)) {
    return fail(c, 409, 'media_missing', 'The file has not reached storage yet. Retry the upload.');
  }

  const { data: updated, error: updateError } = await admin
    .from('booking_media')
    .update({ status: 'uploaded', uploaded_at: new Date().toISOString() })
    .eq('id', mediaId)
    .select('id, booking_id, storage_path, status, uploaded_at')
    .single();
  if (updateError) throw new HTTPException(500, { message: updateError.message, cause: 'media_update' });
  return c.json({ media: updated });
});

app.post('/bookings/:id/media/:mediaId/refresh', async (c) => {
  const { booking } = await mediaBookingAccess(c, c.req.param('id'));
  const mediaId = c.req.param('mediaId');

  const { data: media, error } = await admin
    .from('booking_media')
    .select('id, storage_path, status, mime_type')
    .eq('id', mediaId)
    .eq('booking_id', booking.id)
    .maybeSingle();
  if (error) throw new HTTPException(500, { message: error.message, cause: 'media_read' });
  if (!media) return fail(c, 404, 'not_found', 'That attachment was not found.');
  if (media.status === 'uploaded') {
    return fail(c, 409, 'already_uploaded', 'That file is already uploaded.');
  }

  const { data, error: signError } = await admin.storage
    .from(MEDIA_BUCKET)
    .createSignedUploadUrl(media.storage_path);
  if (signError || !data) {
    throw new HTTPException(500, { message: signError?.message ?? 'Could not refresh the link.', cause: 'media_target' });
  }
  return c.json({
    upload: {
      mediaId: media.id,
      uploadUrl: absoluteStorageUrl(data.signedUrl),
      headers: { 'content-type': media.mime_type ?? 'application/octet-stream', 'x-upsert': 'false' },
      expiresAtISO: new Date(Date.now() + MEDIA_URL_TTL_SECONDS * 1000).toISOString(),
    },
  });
});

app.delete('/bookings/:id/media/:mediaId', async (c) => {
  const { booking } = await mediaBookingAccess(c, c.req.param('id'));
  const mediaId = c.req.param('mediaId');

  const { data: media, error } = await admin
    .from('booking_media')
    .select('id, storage_path')
    .eq('id', mediaId)
    .eq('booking_id', booking.id)
    .maybeSingle();
  if (error) throw new HTTPException(500, { message: error.message, cause: 'media_read' });
  if (!media) return fail(c, 404, 'not_found', 'That attachment was not found.');

  await admin.storage.from(MEDIA_BUCKET).remove([media.storage_path]);
  const { error: deleteError } = await admin.from('booking_media').delete().eq('id', mediaId);
  if (deleteError) throw new HTTPException(500, { message: deleteError.message, cause: 'media_delete' });
  return c.json({ ok: true });
});

const quoteDetail = async (quoteId: string) => {
  const { data, error } = await admin
    .from('quotes')
    .select('id, booking_id, description, quoted_amount, status, inspection_required, quoted_at, responded_at, expires_at, created_at, inspections(id, status, scheduled_at, inspector_id)')
    .eq('id', quoteId)
    .maybeSingle();
  if (error) throw new HTTPException(500, { message: error.message, cause: 'quote_read' });
  return data;
};

const enrichQuotes = async (
  rows: Array<Record<string, unknown> & { booking_id: string }>,
) => {
  const bookingIds = [...new Set(rows.map((row) => row.booking_id))];
  const bookingById = new Map<
    string,
    { reference: string; status: string; scheduled_start: string; total_price: number | string | null; address: { line1?: string | null; area?: string | null } | null }
  >();
  const serviceByBooking = new Map<string, { name: string; slug: string | null }>();
  const crewByBooking = new Map<string, { id: string; name: string; role: string; status: string }[]>();
  if (bookingIds.length > 0) {
    const { data: bookingRows } = await admin
      .from('bookings')
      .select('id, reference, status, scheduled_start, total_price, addresses(line1, area)')
      .in('id', bookingIds);
    for (const booking of bookingRows ?? []) {
      bookingById.set(booking.id, {
        reference: booking.reference,
        status: booking.status,
        scheduled_start: booking.scheduled_start,
        total_price: booking.total_price,
        address: (booking.addresses as { line1?: string | null; area?: string | null } | null) ?? null,
      });
    }

    const { data: itemRows } = await admin
      .from('booking_items')
      .select('booking_id, quantity, services(name, slug)')
      .in('booking_id', bookingIds);
    for (const item of itemRows ?? []) {
      const service = item.services as { name?: string; slug?: string } | null;
      if (service?.name && !serviceByBooking.has(item.booking_id)) {
        serviceByBooking.set(item.booking_id, { name: service.name, slug: service.slug ?? null });
      }
    }

    // The client shows who was assigned once dispatch books a cleaner.
    const { data: assignmentRows } = await admin
      .from('job_assignments')
      .select('booking_id, technician_id, crew_role, status, technician_profiles(display_name, profiles(full_name))')
      .in('booking_id', bookingIds)
      .neq('status', 'removed');
    for (const assignment of assignmentRows ?? []) {
      const technician = assignment.technician_profiles as {
        display_name?: string | null;
        profiles?: { full_name?: string | null } | null;
      } | null;
      const crew = crewByBooking.get(assignment.booking_id) ?? [];
      crew.push({
        id: assignment.technician_id,
        name: technician?.display_name ?? technician?.profiles?.full_name ?? 'Gabfix cleaner',
        role: assignment.crew_role,
        status: assignment.status,
      });
      crewByBooking.set(assignment.booking_id, crew);
    }
  }

  return rows.map((row) => {
    const booking = bookingById.get(row.booking_id);
    const service = serviceByBooking.get(row.booking_id);
    return {
      ...row,
      bookingReference: booking?.reference ?? null,
      bookingStatus: booking?.status ?? null,
      scheduledStart: booking?.scheduled_start ?? null,
      bookingTotal: booking?.total_price ?? null,
      bookingAddress: booking?.address ?? null,
      serviceName: service?.name ?? null,
      serviceSlug: service?.slug ?? null,
      crew: crewByBooking.get(row.booking_id) ?? [],
    };
  });
};

app.get('/quotes', async (c) => {
  const { db } = await session(c);
  const { data, error } = await db
    .from('quotes')
    .select('id, booking_id, description, quoted_amount, status, inspection_required, quoted_at, responded_at, expires_at, created_at, inspections(id, status, scheduled_at, inspector_id)')
    .order('created_at', { ascending: false });
  if (error) throw new HTTPException(500, { message: error.message, cause: 'quotes_read' });

  // The client renders its Requests tab from this list, so attach the booking it
  // belongs to (reference and scheduled slot) and the service being priced. Only the
  // quotes the caller could already read are enriched.
  return c.json({ quotes: await enrichQuotes((data ?? []) as Array<Record<string, unknown> & { booking_id: string }>) });
});

/**
 * The customer decides on a priced quote. Accepting also confirms the booking so
 * it enters the normal workflow (the same place a fixed-price booking lands after
 * confirmation). The desk can see the outcome but does not decide for the customer.
 */
app.post('/quotes/:id/respond', async (c) => {
  const { profile } = await session(c);
  if (profile.role !== 'customer') {
    return fail(c, 403, 'customer_only', 'Only the customer can respond to a quote.');
  }

  const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
  const action = body?.action;
  if (action !== 'accept' && action !== 'decline') {
    return fail(c, 400, 'invalid_action', 'Choose accept or decline.');
  }

  const quote = await quoteDetail(c.req.param('id'));
  if (!quote) return fail(c, 404, 'not_found', 'That quote was not found.');

  const { data: booking, error: bookingError } = await admin
    .from('bookings')
    .select('id, reference, status, customer_id, total_price, promo_code, scheduled_start, addresses(line1, area), booking_items(quantity, services(slug, name))')
    .eq('id', quote.booking_id)
    .maybeSingle();
  if (bookingError) throw new HTTPException(500, { message: bookingError.message, cause: 'booking_read' });
  if (!booking || booking.customer_id !== profile.id) {
    return fail(c, 404, 'not_found', 'That quote was not found.');
  }

  const nextQuoteStatus = action === 'accept' ? 'accepted' : 'declined';
  if (quote.status === nextQuoteStatus) {
    return c.json({ quote: (await enrichQuotes([quote as unknown as Record<string, unknown> & { booking_id: string }]))[0], booking });
  }
  if (quote.status !== 'quoted') {
    return fail(c, 409, 'quote_not_ready', 'This quote cannot be answered right now.');
  }

  const now = new Date().toISOString();
  const { error: quoteError } = await admin
    .from('quotes')
    .update({ status: nextQuoteStatus, responded_at: now })
    .eq('id', quote.id)
    .eq('status', 'quoted');
  if (quoteError) throw new HTTPException(500, { message: quoteError.message, cause: 'quote_update' });

  let nextBooking = booking;
  if (action === 'accept') {
    const quotedAmount = quote.quoted_amount === null ? null : Number(quote.quoted_amount);
    const bookingPatch: Record<string, unknown> = { confirmed_at: now };
    if (quotedAmount !== null && Number.isFinite(quotedAmount)) bookingPatch.total_price = quotedAmount;
    const { data: updatedBooking, error: updateError } = await admin
      .from('bookings')
      .update(bookingPatch)
      .eq('id', booking.id)
      .select('id, reference, status, customer_id, total_price, scheduled_start, addresses(line1, area), booking_items(quantity, services(slug, name))')
      .single();
    if (updateError) throw new HTTPException(500, { message: updateError.message, cause: 'booking_update' });
    nextBooking = updatedBooking;

    if (booking.promo_code) {
      const items = (updatedBooking.booking_items ?? []) as unknown as Array<{
        services?: { slug?: string } | Array<{ slug?: string }>;
      }>;
      const firstService = items[0]?.services;
      const serviceSlug = Array.isArray(firstService) ? firstService[0]?.slug : firstService?.slug;
      const { data: applied, error: promoError } = await admin.rpc('promo_apply', {
        p_code: booking.promo_code,
        p_booking_id: booking.id,
        p_customer: profile.id,
        p_service_slug: serviceSlug,
      }).single();
      const discount = Number(applied?.discount ?? 0);
      if (!promoError && applied?.valid && discount > 0) {
        const discountedTotal = Math.max(0, Number(updatedBooking.total_price ?? 0) - discount);
        const { data: repriced } = await admin
          .from('bookings')
          .update({ total_price: discountedTotal })
          .eq('id', booking.id)
          .select('id, reference, status, customer_id, total_price, scheduled_start, addresses(line1, area), booking_items(quantity, services(slug, name))')
          .single();
        if (repriced) nextBooking = repriced;
      } else {
        // An expired or exhausted code must not linger on a priced booking.
        await admin.from('bookings').update({ promo_code: null }).eq('id', booking.id);
      }
    }

    if (booking.status === 'requested' || booking.status === 'awaiting_confirmation') {
      const { data: moved, error: moveError } = await admin
        .from('bookings')
        .update({ status: 'confirmed' })
        .eq('id', booking.id)
        .in('status', ['requested', 'awaiting_confirmation'])
        .select('id, reference, status, customer_id, total_price, scheduled_start, addresses(line1, area), booking_items(quantity, services(slug, name))')
        .maybeSingle();
      if (moveError) throw new HTTPException(500, { message: moveError.message, cause: 'booking_confirm' });
      if (moved) {
        nextBooking = moved;
        await admin.from('booking_status_history').insert({
          booking_id: booking.id,
          from_status: booking.status,
          to_status: 'confirmed',
          changed_by: profile.id,
          note: 'Customer accepted the quote.',
        });
      }
    }
  }

  const updatedQuote = await quoteDetail(quote.id);
  return c.json({
    quote: (await enrichQuotes([updatedQuote as unknown as Record<string, unknown> & { booking_id: string }]))[0],
    booking: nextBooking,
  });
});

app.get('/support/conversation', async (c) => {
  const { db, profile } = await session(c);
  let { data: conversation } = await db
    .from('support_conversations')
    .select('*')
    .eq('customer_id', profile.id)
    .maybeSingle();

  if (!conversation) {
    const { data: created, error } = await db
      .from('support_conversations')
      .insert({ customer_id: profile.id, category: 'other', status: 'open' })
      .select('*')
      .single();
    if (error) throw new HTTPException(500, { message: error.message, cause: 'conversation_create' });
    conversation = created;
  }

  const { data: messages, error: messagesError } = await db
    .from('support_messages')
    .select('id, sender_id, body, booking_id, created_at')
    .eq('conversation_id', conversation.id)
    .order('created_at');

  if (messagesError) throw new HTTPException(500, { message: messagesError.message, cause: 'messages_read' });
  return c.json({ conversation, messages: messages ?? [] });
});

app.post('/support/messages', async (c) => {
  const { db, profile } = await session(c);
  const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
  const text = typeof body?.body === 'string' ? body.body.trim() : '';
  if (!text) return fail(c, 400, 'message_required', 'Write a message.');

  const { data: conversation } = await db
    .from('support_conversations')
    .select('id')
    .eq('customer_id', profile.id)
    .maybeSingle();
  if (!conversation) return fail(c, 404, 'conversation_missing', 'Open support first.');

  // An empty string is not a booking id; Postgres refuses it for a uuid column.
  const bookingId = typeof body?.bookingId === 'string' ? body.bookingId.trim() : '';
  const { data, error } = await db
    .from('support_messages')
    .insert({
      conversation_id: conversation.id,
      sender_id: profile.id,
      body: text,
      booking_id: bookingId === '' ? null : bookingId,
    })
    .select('id, sender_id, body, booking_id, created_at')
    .single();
  if (error) throw new HTTPException(500, { message: error.message, cause: 'message_insert' });
  return c.json({ message: data }, 201);
});

// Support contacts and rate card are readable by any authenticated user so the app
// can show how to reach support and preview prices before a booking. The internal
// console flags in operations_settings stay desk-only.

app.get('/support/contacts', async (c) => {
  const { db } = await session(c);
  const { data, error } = await db
    .from('operations_settings')
    .select('support_phone, support_whatsapp, support_email, support_hours')
    .maybeSingle();
  if (error) throw new HTTPException(500, { message: error.message, cause: 'settings_read' });
  if (!data) return c.json({}, 404);
  return c.json(data);
});

app.get('/rate-card/card', async (c) => {
  const { db } = await session(c);
  const { data, error } = await db.from('rate_card').select('card').maybeSingle();
  if (error) throw new HTTPException(500, { message: error.message, cause: 'rate_card_read' });
  if (!data) return c.json({ card: null }, 404);
  return c.json({ card: data.card });
});

// Support tickets --------------------------------------------------------------
// `/help` used to keep tickets on the phone only: the customer could pick a category and
// send, but nobody could reply and the ticket vanished with the app. These routes are the
// contract behind the ticket centre (J1), addressed by the reference the app shows.

const TICKET_CATEGORIES = ['general', 'booking', 'payments', 'account', 'cleaner', 'app'];
const TICKET_SUBJECT_MIN = 4;
const TICKET_SUBJECT_MAX = 80;
const TICKET_MESSAGE_MIN = 10;
const TICKET_MESSAGE_MAX = 1_000;

const TICKET_COLUMNS =
  'id, reference, customer_id, category, subject, booking_id, status, last_message_at, created_at, updated_at, bookings(reference)';

type TicketRow = {
  id: string;
  reference: string;
  customer_id: string;
  category: string;
  subject: string;
  booking_id: string | null;
  status: string;
  last_message_at: string;
  created_at: string;
  updated_at: string;
  bookings: { reference: string } | null;
};

type TicketMessageRow = {
  id: string;
  sender_id: string;
  body: string;
  created_at: string;
  attachment_paths?: string[] | null;
};

const TICKET_ATTACHMENT_BUCKET = 'support-attachments';
const TICKET_ATTACHMENT_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};
const TICKET_ATTACHMENT_MAX = 3;
const TICKET_ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;

/** Only paths inside the caller's own folder are accepted (mirrors review photos). */
const ticketAttachmentPaths = (profileId: string, raw: unknown): string[] =>
  (Array.isArray(raw) ? raw : [])
    .filter((path): path is string => typeof path === 'string')
    .filter((path) => path.startsWith(`${profileId}/`) && !path.includes('..'))
    .slice(0, TICKET_ATTACHMENT_MAX);

const signTicketAttachments = async (
  rows: TicketMessageRow[],
): Promise<(TicketMessageRow & { attachments: { path: string; url: string }[] })[]> => {
  const paths = rows.flatMap((row) => row.attachment_paths ?? []);
  if (paths.length === 0) return rows.map((row) => ({ ...row, attachments: [] }));

  const { data: links } = await admin.storage
    .from(TICKET_ATTACHMENT_BUCKET)
    .createSignedUrls(paths, 60 * 60);
  const signed = new Map<string, string>();
  for (const link of links ?? []) {
    if (link.signedUrl) signed.set(link.path, absoluteStorageUrl(link.signedUrl));
  }

  return rows.map((row) => ({
    ...row,
    attachments: (row.attachment_paths ?? [])
      .map((path) => ({ path, url: signed.get(path) ?? '' }))
      .filter((entry) => Boolean(entry.url)),
  }));
};

/**
 * Signed upload links for ticket screenshots. The ticket does not exist yet when the
 * form is filled in, so paths are scoped to the customer only (`<profile>/<uuid>.<ext>`)
 * and the create route re-checks that prefix before storing them.
 */
app.post('/support/tickets/attachments', async (c) => {
  const { profile } = await session(c);
  const body = (await c.req.json().catch(() => null)) as { attachments?: unknown } | null;
  const attachments = Array.isArray(body?.attachments) ? body.attachments : [];
  if (attachments.length === 0) return fail(c, 400, 'attachments_required', 'Choose a file to attach.');
  if (attachments.length > TICKET_ATTACHMENT_MAX) {
    return fail(c, 400, 'too_many_attachments', `Attach up to ${TICKET_ATTACHMENT_MAX} files.`);
  }

  const uploads: { path: string; uploadUrl: string }[] = [];
  for (const raw of attachments) {
    const entry = raw as { contentType?: unknown; bytes?: unknown } | null;
    const contentType = typeof entry?.contentType === 'string' ? entry.contentType.toLowerCase() : '';
    const ext = TICKET_ATTACHMENT_TYPES[contentType];
    if (!ext) return fail(c, 400, 'attachment_type', 'Attachments must be JPEG, PNG or WebP images.');
    const bytes = Number(entry?.bytes);
    if (!Number.isFinite(bytes) || bytes <= 0) {
      return fail(c, 400, 'attachment_size', 'That attachment could not be read.');
    }
    if (bytes > TICKET_ATTACHMENT_MAX_BYTES) {
      return fail(c, 400, 'attachment_too_large', 'Attachments must be 5 MB or smaller.');
    }

    const path = `${profile.id}/${crypto.randomUUID()}.${ext}`;
    const { data, error } = await admin.storage
      .from(TICKET_ATTACHMENT_BUCKET)
      .createSignedUploadUrl(path);
    if (error) throw new HTTPException(500, { message: error.message, cause: 'ticket_attachment_target' });
    uploads.push({ path, uploadUrl: absoluteStorageUrl(data.signedUrl) });
  }

  return c.json({ uploads }, 201);
});

const ticketPayload = (row: TicketRow, messages: TicketMessageRow[] = []) => {
  const ordered = [...messages].sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
  );
  const last = ordered.at(-1);
  return {
    id: row.id,
    reference: row.reference,
    customerId: row.customer_id,
    category: row.category,
    subject: row.subject,
    bookingId: row.booking_id,
    bookingReference: row.bookings?.reference ?? null,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastMessageAt: row.last_message_at,
    messageCount: ordered.length,
    lastMessage: last ? { body: last.body, at: last.created_at, fromDesk: last.sender_id !== row.customer_id } : null,
  };
};

/** The app addresses a ticket by its `GBT-` reference; the desk may hold the UUID. */
async function ticketByReferenceOrId(db: SupabaseClient, ticketId: string) {
  const query = db.from('support_tickets').select(TICKET_COLUMNS).limit(1);
  const { data, error } = UUID_PATTERN.test(ticketId)
    ? await query.eq('id', ticketId).maybeSingle()
    : await query.eq('reference', ticketId.toUpperCase()).maybeSingle();
  if (error) throw new HTTPException(500, { message: error.message, cause: 'ticket_read' });
  return data as unknown as TicketRow | null;
}

app.get('/support/tickets', async (c) => {
  const { db } = await session(c);
  const { data, error } = await db
    .from('support_tickets')
    .select(`${TICKET_COLUMNS}, support_ticket_messages(id, sender_id, body, created_at)`)
    .order('last_message_at', { ascending: false });
  if (error) throw new HTTPException(500, { message: error.message, cause: 'tickets_read' });

  const rows = (data ?? []) as unknown as (TicketRow & { support_ticket_messages: TicketMessageRow[] | null })[];
  return c.json({
    tickets: rows.map((row) => ticketPayload(row, row.support_ticket_messages ?? [])),
  });
});

app.get('/support/tickets/:id', async (c) => {
  const { db } = await session(c);
  const ticket = await ticketByReferenceOrId(db, c.req.param('id'));
  if (!ticket) return fail(c, 404, 'ticket_not_found', 'That ticket was not found.');

  const { data: messages, error } = await db
    .from('support_ticket_messages')
    .select('id, sender_id, body, created_at, attachment_paths')
    .eq('ticket_id', ticket.id)
    .order('created_at');
  if (error) throw new HTTPException(500, { message: error.message, cause: 'ticket_messages_read' });

  const rows = (messages ?? []) as TicketMessageRow[];
  return c.json({
    ticket: ticketPayload(ticket, rows),
    messages: await signTicketAttachments(rows),
  });
});

app.post('/support/tickets', async (c) => {
  const { db, profile } = await session(c);
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  const subject = typeof body?.subject === 'string' ? body.subject.trim() : '';
  const message = typeof body?.message === 'string' ? body.message.trim() : '';
  const category = typeof body?.category === 'string' ? body.category : 'general';

  if (!TICKET_CATEGORIES.includes(category)) {
    return fail(c, 400, 'invalid_category', 'Choose a support category.');
  }
  if (subject.length < TICKET_SUBJECT_MIN || subject.length > TICKET_SUBJECT_MAX) {
    return fail(c, 400, 'invalid_subject', `Subject must be ${TICKET_SUBJECT_MIN}–${TICKET_SUBJECT_MAX} characters.`);
  }
  if (message.length < TICKET_MESSAGE_MIN || message.length > TICKET_MESSAGE_MAX) {
    return fail(c, 400, 'invalid_message', `Message must be ${TICKET_MESSAGE_MIN}–${TICKET_MESSAGE_MAX.toLocaleString('en-US')} characters.`);
  }

  // The app sends the reference the customer sees on the booking.
  let bookingId: string | null = null;
  const bookingRef = typeof body?.bookingId === 'string' ? body.bookingId.trim() : '';
  if (bookingRef) {
    const booking = await bookingByReferenceOrId(bookingRef);
    if (!booking) return fail(c, 400, 'booking_not_found', 'We could not find that booking reference.');
    if (booking.customer_id !== profile.id) {
      return fail(c, 403, 'booking_forbidden', 'That booking belongs to another account.');
    }
    bookingId = booking.id;
  }

  let created: TicketRow | null = null;
  let lastError: { code?: string; message: string } | null = null;
  // `GBT-XXXXXX` is six random hex characters; a collision is unlikely but cheap to retry.
  for (let attempt = 0; attempt < 5 && !created; attempt += 1) {
    const { data, error } = await db
      .from('support_tickets')
      .insert({ customer_id: profile.id, category, subject, booking_id: bookingId })
      .select(TICKET_COLUMNS)
      .single();
    if (!error) created = data as unknown as TicketRow;
    else {
      lastError = error;
      if (error.code !== '23505') break;
    }
  }
  if (!created) {
    throw new HTTPException(500, { message: lastError?.message ?? 'Ticket could not be created.', cause: 'ticket_insert' });
  }

  const attachmentPaths = ticketAttachmentPaths(profile.id, body?.attachmentPaths);
  const { data: firstMessage, error: messageError } = await db
    .from('support_ticket_messages')
    .insert({
      ticket_id: created.id,
      sender_id: profile.id,
      body: message,
      attachment_paths: attachmentPaths,
    })
    .select('id, sender_id, body, created_at, attachment_paths')
    .single();
  if (messageError) throw new HTTPException(500, { message: messageError.message, cause: 'ticket_message_insert' });

  return c.json(
    {
      ticket: ticketPayload(created, [firstMessage as TicketMessageRow]),
      messages: await signTicketAttachments([firstMessage as TicketMessageRow]),
    },
    201,
  );
});

app.post('/support/tickets/:id/messages', async (c) => {
  const { db, profile } = await session(c);
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  const text = typeof body?.body === 'string' ? body.body.trim() : '';
  if (!text) return fail(c, 400, 'message_required', 'Write a reply.');
  if (text.length > TICKET_MESSAGE_MAX) {
    return fail(c, 400, 'invalid_message', `Replies must be ${TICKET_MESSAGE_MAX.toLocaleString('en-US')} characters or fewer.`);
  }

  const ticket = await ticketByReferenceOrId(db, c.req.param('id'));
  if (!ticket) return fail(c, 404, 'ticket_not_found', 'That ticket was not found.');

  const { data, error } = await db
    .from('support_ticket_messages')
    .insert({ ticket_id: ticket.id, sender_id: profile.id, body: text })
    .select('id, sender_id, body, created_at')
    .single();
  if (error) throw new HTTPException(500, { message: error.message, cause: 'ticket_message_insert' });

  return c.json({ message: data }, 201);
});

app.post('/support/tickets/:id/resolve', async (c) => {
  const { db } = await session(c);
  const ticket = await ticketByReferenceOrId(db, c.req.param('id'));
  if (!ticket) return fail(c, 404, 'ticket_not_found', 'That ticket was not found.');

  if (ticket.status !== 'resolved') {
    const { error } = await db
      .from('support_tickets')
      .update({ status: 'resolved' })
      .eq('id', ticket.id);
    if (error) throw new HTTPException(500, { message: error.message, cause: 'ticket_resolve' });
  }

  const resolved = await ticketByReferenceOrId(db, ticket.id);
  return c.json({ ticket: ticketPayload(resolved ?? { ...ticket, status: 'resolved' }) });
});

type BookingThreadRow = {
  id: string;
  booking_id: string;
  customer_id: string;
  lead_id: string | null;
  last_message_at: string;
  customer_last_read_at: string | null;
  lead_last_read_at: string | null;
  bookings: { reference: string; scheduled_start: string; status: string } | null;
  customer: { id: string; full_name: string } | null;
  lead: { id: string; full_name: string } | null;
  booking_messages: { id: string; sender_id: string; body: string; created_at: string }[];
};

const CHAT_MEDIA_BUCKET = 'chat-media';

const THREAD_COLUMNS =
  'id, booking_id, customer_id, lead_id, last_message_at, customer_last_read_at, lead_last_read_at, bookings(reference, scheduled_start, status), customer:profiles!booking_threads_customer_id_fkey(id, full_name), lead:profiles!booking_threads_lead_id_fkey(id, full_name), booking_messages(id, sender_id, body, created_at)';

/** Booking chat threads the caller can see (customer, assigned crew or desk). */
app.get('/threads', async (c) => {
  const { db, profile } = await session(c);
  const { data, error } = await db
    .from('booking_threads')
    .select(THREAD_COLUMNS)
    .order('last_message_at', { ascending: false })
    .order('created_at', { referencedTable: 'booking_messages', ascending: false })
    .limit(1, { referencedTable: 'booking_messages' });

  if (error) throw new HTTPException(500, { message: error.message, cause: 'threads_read' });

  // A finished job drops out of the inbox even before its thread is archived.
  const rows = ((data ?? []) as unknown as BookingThreadRow[]).filter(
    (thread) => thread.bookings?.status !== 'completed',
  );

  // Technicians can rename themselves in the ERP; customers should see that
  // name rather than the profile name they signed up with.
  const leadIds = [...new Set(rows.map((thread) => thread.lead_id).filter(Boolean))] as string[];
  const technicianNames = new Map<string, string>();
  if (leadIds.length > 0) {
    const { data: technicians } = await admin
      .from('technician_profiles')
      .select('user_id, display_name')
      .in('user_id', leadIds);
    for (const technician of technicians ?? []) {
      if (technician.display_name) technicianNames.set(technician.user_id, technician.display_name);
    }
  }

  const threads = rows.map((thread) => {
    const last = thread.booking_messages?.[0] ?? null;
    const readAt =
      thread.customer_id === profile.id ? thread.customer_last_read_at : thread.lead_last_read_at;
    const mine = last?.sender_id === profile.id;
    const lead = thread.lead
      ? {
          ...thread.lead,
          full_name: technicianNames.get(thread.lead.id) ?? thread.lead.full_name,
        }
      : null;
    return {
      id: thread.id,
      bookingId: thread.booking_id,
      reference: thread.bookings?.reference ?? null,
      status: thread.bookings?.status ?? null,
      scheduledStart: thread.bookings?.scheduled_start ?? null,
      customer: thread.customer,
      lead,
      lastMessage: last,
      unread:
        last && !mine && (!readAt || new Date(last.created_at) > new Date(readAt)) ? 1 : 0,
    };
  });

  return c.json({ threads, viewerId: profile.id });
});

/** Marks the caller's side of a thread as read without failing the message read. */
const markThreadRead = async (
  db: Session['db'],
  profile: Profile,
  thread: { id: string; customer_id: string; lead_id: string | null },
) => {
  const now = new Date().toISOString();
  if (thread.customer_id === profile.id) {
    await db.from('booking_threads').update({ customer_last_read_at: now }).eq('id', thread.id);
  }
  if (thread.lead_id === profile.id) {
    await db.from('booking_threads').update({ lead_last_read_at: now }).eq('id', thread.id);
  }
};

app.get('/threads/:id/messages', async (c) => {
  const { db, profile } = await session(c);
  const threadId = c.req.param('id');
  const { data: thread, error: threadError } = await db
    .from('booking_threads')
    .select('id, booking_id, customer_id, lead_id, bookings(reference, scheduled_start, status), customer:profiles!booking_threads_customer_id_fkey(id, full_name), lead:profiles!booking_threads_lead_id_fkey(id, full_name)')
    .eq('id', threadId)
    .maybeSingle();

  if (threadError) throw new HTTPException(500, { message: threadError.message, cause: 'thread_read' });
  if (!thread) return fail(c, 404, 'not_found', 'That conversation was not found.');

  const { data: messages, error } = await db
    .from('booking_messages')
    .select('id, sender_id, body, created_at, media_path, media_kind, media_mime, media_bytes, media_duration_ms, profiles!booking_messages_sender_id_fkey(full_name)')
    .eq('thread_id', threadId)
    .order('created_at');

  if (error) throw new HTTPException(500, { message: error.message, cause: 'messages_read' });

  // Attachments are private, so the app gets short-lived links with the messages.
  const rows = (messages ?? []) as unknown as { media_path: string | null }[];
  const mediaPaths = rows
    .map((row) => row.media_path)
    .filter((path): path is string => typeof path === 'string' && path.length > 0);
  const mediaUrls = new Map<string, string>();
  if (mediaPaths.length > 0) {
    const { data: signed } = await admin.storage
      .from(CHAT_MEDIA_BUCKET)
      .createSignedUrls(mediaPaths, MEDIA_URL_TTL_SECONDS);
    for (const entry of signed ?? []) {
      const url = entry.signedUrl ? absoluteStorageUrl(entry.signedUrl) : null;
      if (url && entry.path) mediaUrls.set(entry.path, url);
    }
  }

  await markThreadRead(db, profile, thread);

  return c.json({
    thread,
    messages: rows.map((row) => ({
      ...row,
      mediaUrl: row.media_path ? mediaUrls.get(row.media_path) ?? null : null,
    })),
    viewerId: profile.id,
  });
});

/** Issues one signed PUT for a chat attachment, under this thread's folder. */
app.post('/threads/:id/media', async (c) => {
  const { db } = await session(c);
  const threadId = c.req.param('id');
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;

  const { data: thread } = await db
    .from('booking_threads')
    .select('id')
    .eq('id', threadId)
    .maybeSingle();
  if (!thread) return fail(c, 404, 'not_found', 'That conversation was not found.');

  const input: MediaInput = {
    kind: body?.kind,
    mimeType: body?.mimeType,
    bytes: body?.bytes,
    durationMs: body?.durationMs,
  };
  const invalid = mediaInputError([input]);
  if (invalid) return fail(c, 400, 'invalid_media', invalid);

  const mime = String(input.mimeType);
  const path = `threads/${threadId}/${crypto.randomUUID()}.${mediaExt(mime)}`;
  const { data, error } = await admin.storage
    .from(CHAT_MEDIA_BUCKET)
    .createSignedUploadUrl(path);
  if (error || !data) {
    throw new HTTPException(500, {
      message: error?.message ?? 'Could not create an upload link.',
      cause: 'chat_media_upload',
    });
  }

  return c.json({
    upload: {
      path,
      uploadUrl: absoluteStorageUrl(data.signedUrl),
      headers: { 'content-type': mime, 'x-upsert': 'false' },
      expiresAtISO: new Date(Date.now() + MEDIA_URL_TTL_SECONDS * 1000).toISOString(),
    },
  });
});

app.post('/threads/:id/messages', async (c) => {
  const { db, profile } = await session(c);
  const threadId = c.req.param('id');
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  const text = typeof body?.body === 'string' ? body.body.trim() : '';
  const mediaPath = typeof body?.mediaPath === 'string' ? body.mediaPath : '';
  const mediaKind = body?.mediaKind === 'video' ? 'video' : body?.mediaKind === 'image' ? 'image' : null;
  if (!text && !mediaPath) return fail(c, 400, 'message_required', 'Write a message.');
  if (text.length > 2000) return fail(c, 400, 'message_too_long', 'Keep the message under 2000 characters.');
  if (mediaPath && (!mediaKind || !mediaPath.startsWith(`threads/${threadId}/`))) {
    return fail(c, 400, 'invalid_media', 'That attachment could not be sent.');
  }

  const { data: thread } = await db
    .from('booking_threads')
    .select('id, customer_id, lead_id')
    .eq('id', threadId)
    .maybeSingle();
  if (!thread) return fail(c, 404, 'not_found', 'That conversation was not found.');

  const { data, error } = await db
    .from('booking_messages')
    .insert({
      thread_id: threadId,
      sender_id: profile.id,
      body: text,
      ...(mediaPath
        ? {
            media_path: mediaPath,
            media_kind: mediaKind,
            media_mime: typeof body?.mediaMime === 'string' ? body.mediaMime : null,
            media_bytes: Number.isFinite(Number(body?.mediaBytes)) ? Number(body?.mediaBytes) : null,
            media_duration_ms: Number.isFinite(Number(body?.mediaDurationMs))
              ? Number(body?.mediaDurationMs)
              : null,
          }
        : {}),
    })
    .select('id, sender_id, body, created_at, media_path, media_kind, media_duration_ms')
    .single();
  if (error) throw new HTTPException(500, { message: error.message, cause: 'message_insert' });

  await markThreadRead(db, profile, thread);
  return c.json({ message: { ...data, sender_name: profile.full_name } }, 201);
});

// Closing a job's chat ---------------------------------------------------------

const CHAT_ARCHIVE_BUCKET = 'chat-archives';

type ArchiveThread = {
  id: string;
  booking_id: string;
  customer_id: string;
  lead_id: string | null;
  created_at: string;
  bookings: { reference: string | null; status: string } | null;
  customer: { id: string; full_name: string } | null;
  lead: { id: string; full_name: string } | null;
};

/**
 * Writes one thread as JSONL to the private archive, then removes it from the
 * database. Every line is a JSON object: a `thread` header, then one `message`.
 */
async function archiveBookingThread(thread: ArchiveThread, archivedBy: string) {
  const { data: messages, error: messagesError } = await admin
    .from('booking_messages')
    .select('id, sender_id, body, created_at, profiles!booking_messages_sender_id_fkey(full_name)')
    .eq('thread_id', thread.id)
    .order('created_at');
  if (messagesError) throw new HTTPException(500, { message: messagesError.message, cause: 'messages_read' });

  const archivedAt = new Date().toISOString();
  const rows = (messages ?? []) as unknown as {
    id: string;
    sender_id: string;
    body: string;
    created_at: string;
    profiles: { full_name: string } | { full_name: string }[] | null;
  }[];
  const senderName = (row: (typeof rows)[number]) =>
    (Array.isArray(row.profiles) ? row.profiles[0]?.full_name : row.profiles?.full_name) ?? 'Gabfix';

  const threadHeader = {
    type: 'thread',
    thread_id: thread.id,
    booking_id: thread.booking_id,
    reference: thread.bookings?.reference ?? null,
    booking_status: thread.bookings?.status ?? null,
    customer: thread.customer,
    technician: thread.lead,
    created_at: thread.created_at,
    archived_at: archivedAt,
    archived_by: archivedBy,
    message_count: rows.length,
  };
  const lines = [
    JSON.stringify(threadHeader),
    ...rows.map((row) =>
      JSON.stringify({
        type: 'message',
        id: row.id,
        thread_id: thread.id,
        sender_id: row.sender_id,
        sender_name: senderName(row),
        body: row.body,
        created_at: row.created_at,
      }),
    ),
  ];

  const safeReference = String(thread.bookings?.reference ?? thread.booking_id).replace(/[^A-Za-z0-9_-]/g, '');
  // The backup is named after the booking, e.g. GBX-45RT67436T.jsonl.
  const path = `booking-chats/${safeReference}.jsonl`;
  const { error: uploadError } = await admin.storage
    .from(CHAT_ARCHIVE_BUCKET)
    .upload(path, new Blob([`${lines.join('\n')}\n`], { type: 'application/x-ndjson' }), {
      contentType: 'application/x-ndjson',
      upsert: true,
    });
  if (uploadError) {
    throw new HTTPException(500, { message: uploadError.message, cause: 'chat_archive_write' });
  }

  // Only clear the database once the backup is safely written.
  const { error: deleteError } = await admin
    .from('booking_threads')
    .delete()
    .eq('id', thread.id);
  if (deleteError) {
    throw new HTTPException(500, { message: deleteError.message, cause: 'chat_archive_delete' });
  }

  return { path, messages: rows.length };
}

/**
 * A finished job must not keep a live thread. The ERP archives when it completes
 * the job, but that call is best effort (offline device, function restart), so the
 * owner console sweeps anything left behind before listing the archive.
 */
async function archiveCompletedChats(archivedBy: string): Promise<void> {
  const { data } = await admin
    .from('booking_threads')
    .select('id, booking_id, customer_id, lead_id, created_at, bookings!inner(reference, status), customer:profiles!booking_threads_customer_id_fkey(id, full_name), lead:profiles!booking_threads_lead_id_fkey(id, full_name)')
    .eq('bookings.status', 'completed');

  for (const thread of (data ?? []) as unknown as ArchiveThread[]) {
    try {
      await archiveBookingThread(thread, archivedBy);
    } catch {
      // Keep the console usable; the next visit retries this thread.
    }
  }
}

/**
 * Exports one booking's conversation as JSONL and removes it from the database.
 * The ERP calls this after `complete_job`; the desk can call it too.
 */
app.post('/bookings/:id/chat/archive', async (c) => {
  const { profile } = await session(c);
  const bookingId = c.req.param('id');

  const { data: booking, error: bookingError } = await admin
    .from('bookings')
    .select('id, reference, status, customer_id')
    .eq('id', bookingId)
    .maybeSingle();
  if (bookingError) throw new HTTPException(500, { message: bookingError.message, cause: 'booking_read' });
  if (!booking) return fail(c, 404, 'not_found', 'That booking was not found.');

  const deskRoles = ['admin', 'manager', 'customer_relations'];
  let allowed = deskRoles.includes(profile.role);
  if (!allowed) {
    const { data: assignment } = await admin
      .from('job_assignments')
      .select('id')
      .eq('booking_id', bookingId)
      .eq('technician_id', profile.id)
      .neq('status', 'removed')
      .limit(1)
      .maybeSingle();
    allowed = !!assignment;
  }
  if (!allowed) return fail(c, 403, 'forbidden', 'Only the crew or the desk can close this chat.');

  const { data: thread, error: threadError } = await admin
    .from('booking_threads')
    .select('id, booking_id, customer_id, lead_id, created_at, bookings(reference, status), customer:profiles!booking_threads_customer_id_fkey(id, full_name), lead:profiles!booking_threads_lead_id_fkey(id, full_name)')
    .eq('booking_id', bookingId)
    .maybeSingle();
  if (threadError) throw new HTTPException(500, { message: threadError.message, cause: 'thread_read' });
  if (!thread) return c.json({ archived: false, path: null, messages: 0 });

  const archived = await archiveBookingThread(thread as unknown as ArchiveThread, profile.id);
  return c.json({ archived: true, path: archived.path, messages: archived.messages });
});

// The owner-only archive console reads through the API, so storage stays private.
async function requireAdmin(c: Context) {
  const current = await session(c);
  if (current.profile.role !== 'admin') {
    throw new HTTPException(403, { message: 'Only an owner can open chat archives.', cause: 'forbidden' });
  }
  return current;
}

app.get('/chat-archives', async (c) => {
  const { profile } = await requireAdmin(c);
  // Pick up chats whose completion-time archive call did not land.
  await archiveCompletedChats(profile.id);
  const { data, error } = await admin.storage.from(CHAT_ARCHIVE_BUCKET).list('booking-chats', {
    limit: 200,
    sortBy: { column: 'name', order: 'desc' },
  });
  if (error) throw new HTTPException(500, { message: error.message, cause: 'archive_list' });

  return c.json({
    files: (data ?? [])
      .filter((file) => file.name.endsWith('.jsonl'))
      .map((file) => ({
        path: `booking-chats/${file.name}`,
        name: file.name,
        size: Number(file.metadata?.size ?? 0),
        updatedAt: file.updated_at ?? file.created_at ?? null,
      })),
  });
});

app.get('/chat-archives/download', async (c) => {
  await requireAdmin(c);
  const path = (c.req.query('path') ?? '').trim();
  if (!path.startsWith('booking-chats/') || !path.endsWith('.jsonl') || path.includes('..')) {
    return fail(c, 400, 'invalid_path', 'Choose an archive file.');
  }
  const { data, error } = await admin.storage.from(CHAT_ARCHIVE_BUCKET).createSignedUrl(path, 120);
  if (error || !data) {
    throw new HTTPException(500, {
      message: error?.message ?? 'Could not create a download link.',
      cause: 'archive_download',
    });
  }
  return c.json({ url: absoluteStorageUrl(data.signedUrl), name: path.split('/').pop() });
});

app.get('/notifications', async (c) => {
  const { db, profile } = await session(c);
  const { data, error } = await db
    .from('notifications')
    .select('id, title, body, type, category, data, read_at, created_at')
    .eq('user_id', profile.id)
    .neq('type', 'chat')
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw new HTTPException(500, { message: error.message, cause: 'notifications_read' });
  return c.json({ notifications: data ?? [] });
});

app.get('/notifications/unread', async (c) => {
  const { db, profile } = await session(c);
  const { data, error } = await db
    .from('notifications')
    .select('id, title, body, type, category, data, created_at')
    .eq('user_id', profile.id)
    .is('read_at', null)
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw new HTTPException(500, { message: error.message, cause: 'notifications_read' });
  return c.json({ notifications: data ?? [] });
});

app.patch('/notifications/:id/read', async (c) => {
  const { db, profile } = await session(c);
  const id = c.req.param('id');
  const { data: notification, error: lookupError } = await db
    .from('notifications')
    .select('id, user_id')
    .eq('id', id)
    .maybeSingle();
  if (lookupError) throw new HTTPException(500, { message: lookupError.message, cause: 'notifications_read' });
  if (!notification || notification.user_id !== profile.id) {
    return c.json({ error: { code: 'not_found', message: 'That notification was not found.' } }, 404);
  }
  const { error: updateError } = await db
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', profile.id);
  if (updateError) throw new HTTPException(500, { message: updateError.message, cause: 'notifications_update' });
  return c.json({ ok: true });
});

app.post('/notifications/mark-all-read', async (c) => {
  const { db, profile } = await session(c);
  const body = (await c.req.json().catch(() => null)) as { ids?: unknown } | null;
  // Server rows have UUID ids. Local-only rows (push identifiers, the welcome
  // seed) keep ids like `booking-review-...`; sending those to a uuid column
  // makes Postgres reject the whole update. Skip them here.
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const ids = Array.isArray(body?.ids)
    ? body.ids.filter((id): id is string => typeof id === 'string' && uuid.test(id))
    : [];
  if (!ids.length) {
    return c.json({ ok: true });
  }
  const { error: updateError } = await db
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .in('id', ids)
    .eq('user_id', profile.id)
    .is('read_at', null);
  if (updateError) throw new HTTPException(500, { message: updateError.message, cause: 'notifications_update' });
  return c.json({ ok: true });
});

// Push preferences are read by `push-dispatch`: push_enabled stops every push,
// promotions gates promos, and quiet hours hold desk/promo/sales pushes.
app.get('/notification-preferences', async (c) => {
  const { db, profile } = await session(c);
  const { data, error } = await db
    .from('notification_preferences')
    .select('push_enabled, booking_updates, payment_updates, promotions, quiet_hours_enabled, quiet_start, quiet_end')
    .eq('user_id', profile.id)
    .maybeSingle();
  if (error) throw new HTTPException(500, { message: error.message, cause: 'preferences_read' });
  return c.json({ preferences: data ?? null });
});

app.put('/notification-preferences', async (c) => {
  const { profile } = await session(c);
  const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
  const time = (value: unknown, fallback: string): string | null => {
    if (value === undefined) return fallback;
    return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : null;
  };
  const quietStart = time(body?.quiet_start, '21:00');
  const quietEnd = time(body?.quiet_end, '07:00');
  if (quietStart === null || quietEnd === null) {
    return fail(c, 400, 'quiet_hours_invalid', 'Quiet hours must use HH:MM.');
  }
  const flag = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback);
  const row = {
    user_id: profile.id,
    push_enabled: flag(body?.push_enabled, true),
    booking_updates: flag(body?.booking_updates, true),
    payment_updates: flag(body?.payment_updates, true),
    promotions: flag(body?.promotions, false),
    quiet_hours_enabled: flag(body?.quiet_hours_enabled, false),
    quiet_start: quietStart,
    quiet_end: quietEnd,
    updated_at: new Date().toISOString(),
  };
  const { error } = await admin
    .from('notification_preferences')
    .upsert(row, { onConflict: 'user_id' });
  if (error) throw new HTTPException(500, { message: error.message, cause: 'preferences_write' });
  return c.json({ preferences: row });
});


/**
 * Push delivery addresses `device_tokens`, so each installed app registers here.
 * The same handset can change accounts after sign-out, so a token is reassigned
 * to the caller instead of blocking on the unique constraint.
 */
// C2 — permanent customer deletion (D14).
//
// Password confirmation happens here against Supabase Auth, not on the device, so a
// stolen session alone cannot delete an account. The blanking runs in
// `finalise_customer_deletion()` and the Auth user is removed last, which ends every
// session and makes signing in impossible.

const deletionPhoneCode = async (phone: string): Promise<string> => {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(SERVICE_KEY),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(phone));
  return Array.from(new Uint8Array(signature))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
};

type DeletionBlockers = {
  canDelete: boolean;
  upcomingBookings: number;
  outstandingBalance: number;
  openDisputes: number;
};

app.get('/account/deletion', async (c) => {
  const { db, profile } = await session(c);
  if (profile.role !== 'customer') {
    return fail(c, 403, 'staff_account', 'Staff accounts are deactivated by an owner, never deleted.');
  }

  const { data, error } = await db.rpc('account_deletion_status');
  if (error) return fail(c, 400, 'deletion_status', error.message);

  const row = (data ?? {}) as Record<string, unknown>;
  const blockers: DeletionBlockers = {
    canDelete: Boolean(row.canDelete),
    upcomingBookings: money(row.upcomingBookings),
    outstandingBalance: money(row.outstandingBalance),
    openDisputes: money(row.openDisputes),
  };
  return c.json({ status: blockers });
});

app.post('/account/delete', async (c) => {
  const { profile, userId } = await session(c);
  if (profile.role !== 'customer') {
    return fail(c, 403, 'staff_account', 'Staff accounts are deactivated by an owner, never deleted.');
  }

  const body = (await c.req.json().catch(() => null)) as
    | { password?: unknown; reason?: unknown }
    | null;
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!password) {
    return fail(c, 400, 'password_required', 'Enter your password to confirm deletion.');
  }

  const { data: blockerRow, error: blockerError } = await admin.rpc('account_deletion_blockers', {
    p_profile: profile.id,
  });
  if (blockerError) return fail(c, 400, 'deletion_status', blockerError.message);
  const blockers = (blockerRow ?? {}) as Record<string, unknown>;
  if (!blockers.canDelete) {
    return fail(
      c,
      409,
      'deletion_blocked',
      'Settle your open bookings, balance or cash dispute before deleting the account.',
    );
  }

  const { data: authUser } = await admin.auth.admin.getUserById(userId);
  const email = authUser.user?.email ?? '';
  if (!email) {
    return fail(c, 409, 'no_login', 'This account has no password sign-in to confirm.');
  }

  const { error: passwordError } = await anonAuth().auth.signInWithPassword({ email, password });
  if (passwordError) {
    return fail(c, 401, 'password_mismatch', 'That password does not match this account.');
  }

  const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 500) : '';
  const { data, error } = await admin.rpc('finalise_customer_deletion', {
    p_profile: profile.id,
    p_phone_code: await deletionPhoneCode(profile.phone ?? 'deleted'),
    p_reason: reason || null,
    p_deleted_by: null,
  });
  if (error) return fail(c, 409, 'deletion_blocked', error.message);

  const { error: removeError } = await admin.auth.admin.deleteUser(userId);
  if (removeError) {
    console.error('[api] account blanked but the auth user remains', removeError.message);
    return fail(
      c,
      500,
      'session_close_failed',
      'Your details were removed but we could not close the sign-in. Contact support so we can finish it.',
    );
  }

  return c.json({ deleted: true, ...(data as Record<string, unknown>) });
});

app.post('/device-tokens', async (c) => {
  const { db, profile } = await session(c);
  const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
  const token = typeof body?.token === 'string' ? body.token.trim() : '';
  const platform = body?.platform;
  if (!token) return fail(c, 400, 'token_required', 'A push token is required.');
  if (platform !== 'ios' && platform !== 'android') {
    return fail(c, 400, 'platform_invalid', 'Platform must be ios or android.');
  }

  await admin.from('device_tokens').delete().eq('expo_push_token', token).neq('user_id', profile.id);

  const { data, error } = await db
    .from('device_tokens')
    .upsert(
      {
        user_id: profile.id,
        expo_push_token: token,
        platform,
        last_seen_at: new Date().toISOString(),
      },
      { onConflict: 'expo_push_token' },
    )
    .select('id, platform, last_seen_at')
    .single();
  if (error) throw new HTTPException(500, { message: error.message, cause: 'device_token_write' });
  return c.json({ token: data }, 201);
});


// Sends the signed-in staff member a test alert. It goes through the normal
// notifications pipeline, so it reaches every registered phone and browser.
app.post('/notifications/test-push', async (c) => {
  const { profile } = await session(c);
  const { data, error } = await admin
    .from('notifications')
    .insert({
      user_id: profile.id,
      title: 'Test notification',
      body: 'Alerts are on for this device. You will see booking updates here.',
      type: 'system',
      category: 'system',
      data: { type: 'system', route: '/' },
      push_state: 'pending',
      event_key: `test_push:${profile.id}:${crypto.randomUUID()}`,
    })
    .select('id')
    .single();
  if (error) throw new HTTPException(500, { message: error.message, cause: 'test_push_write' });
  return c.json({ notification: data }, 201);
});


// ---------- Devices, sessions and login activity (W7) -----------------
// The app listed its own handset plus a fabricated "Sample device" and signed devices
// out locally. These routes make the server the record: one device_sessions row per
// (customer, device), a sign-in trail in login_events, and revocations the API enforces.

const SESSION_PLATFORMS = new Set(['android', 'ios', 'web']);
const loginEventKinds = new Set(['sign-in', 'failed', 'password-changed', 'two-factor-on', 'two-factor-off']);

const shortText = (value: unknown, max = 200): string =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';

type DeviceSessionRow = {
  id: string;
  device_id: string;
  name: string;
  platform: string;
  os_version: string | null;
  app_version: string | null;
  approx_location: string | null;
  signed_in_at: string;
  last_used_at: string;
};

const mapDeviceSession = (row: DeviceSessionRow) => ({
  id: row.id,
  deviceId: row.device_id,
  name: row.name,
  platform: row.platform,
  osVersion: row.os_version ?? undefined,
  appVersion: row.app_version ?? undefined,
  approxLocation: row.approx_location ?? undefined,
  signedInAtISO: row.signed_in_at,
  lastUsedAtISO: row.last_used_at,
});

/** A composite-returning RPC comes back as one object, a set-returning one as an array. */
const firstRow = <T>(data: unknown): T | null => {
  if (Array.isArray(data)) return (data[0] as T | undefined) ?? null;
  return (data as T | null) ?? null;
};

/**
 * Called on every signed-in launch: registers this handset, or refreshes its "last used"
 * stamp. A device that was signed out from elsewhere is revived only by a fresh sign-in,
 * which is why this route accepts a revoked device where every other route refuses it.
 */
app.post('/sessions', async (c) => {
  const { db, profile } = await session(c, { allowRevokedDevice: true });
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  const deviceId = shortText(body?.deviceId, 128);
  const platform = shortText(body?.platform, 16);
  if (!deviceId) return fail(c, 400, 'device_required', 'A device id is required.');
  if (!SESSION_PLATFORMS.has(platform)) {
    return fail(c, 400, 'platform_invalid', 'Platform must be android, ios or web.');
  }

  // The RPC is security definer over `auth.uid()`, so it runs as the customer's own
  // client; the service role has no user claim to attribute the row to.
  const { data, error } = await db.rpc('device_session_register', {
    p_device_id: deviceId,
    p_name: shortText(body?.name, 120) || 'This phone',
    p_platform: platform,
    p_os_version: shortText(body?.osVersion, 60) || null,
    p_app_version: shortText(body?.appVersion, 40) || null,
    p_approx_location: shortText(body?.approxLocation, 120) || null,
  });
  if (error) {
    if (error.code === 'DS400') return fail(c, 400, 'device_invalid', error.message);
    throw new HTTPException(500, { message: error.message, cause: 'device_session_register' });
  }

  const row = firstRow<DeviceSessionRow>(data);
  if (!row) throw new HTTPException(500, { message: 'The device was not saved.', cause: 'device_session_register' });
  return c.json({ session: { ...mapDeviceSession(row), current: true }, profileId: profile.id }, 201);
});

/** Every device this customer still has signed in, newest use first. */
app.get('/sessions', async (c) => {
  const { db } = await session(c);
  const { data, error } = await db
    .from('device_sessions')
    .select('id, device_id, name, platform, os_version, app_version, approx_location, signed_in_at, last_used_at')
    .is('revoked_at', null)
    .order('last_used_at', { ascending: false })
    .limit(50);
  if (error) throw new HTTPException(500, { message: error.message, cause: 'device_sessions_read' });

  const rows = (data ?? []) as DeviceSessionRow[];
  return c.json({ sessions: rows.map(mapDeviceSession) });
});

app.delete('/sessions/:id', async (c) => {
  const { db } = await session(c);
  const { data, error } = await db.rpc('device_session_sign_out', { p_id: c.req.param('id') });
  if (error) throw new HTTPException(500, { message: error.message, cause: 'device_session_sign_out' });
  if (!data) return fail(c, 404, 'not_found', 'That device is no longer signed in.');
  return c.json({ signedOut: true });
});

app.post('/sessions/sign-out-others', async (c) => {
  const { db } = await session(c);
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  const deviceId = shortText(body?.deviceId, 128) || null;
  const { data, error } = await db.rpc('device_session_sign_out_others', {
    p_keep_device_id: deviceId,
  });
  if (error) throw new HTTPException(500, { message: error.message, cause: 'device_session_sign_out_others' });
  return c.json({ signedOut: Number(data ?? 0) });
});

app.get('/login-activity', async (c) => {
  const { db } = await session(c);
  const limit = Math.min(Number(c.req.query('limit') ?? 20) || 20, 50);
  const { data, error } = await db
    .from('login_events')
    .select('id, kind, method, device_name, platform, device_id, new_device, location, created_at')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw new HTTPException(500, { message: error.message, cause: 'login_events_read' });

  type LoginEventRow = {
    id: string;
    kind: string;
    method: string | null;
    device_name: string | null;
    platform: string | null;
    device_id: string | null;
    new_device: boolean;
    location: string | null;
    created_at: string;
  };

  return c.json({
    events: ((data ?? []) as LoginEventRow[]).map((row) => ({
      id: row.id,
      type: row.kind,
      atISO: row.created_at,
      method: row.method ?? undefined,
      deviceName: row.device_name ?? undefined,
      platform: row.platform ?? undefined,
      deviceId: row.device_id ?? undefined,
      approxLocation: row.location ?? undefined,
      newDevice: row.new_device,
    })),
  });
});

/** Password and two-factor changes the app reports; device and place come from the server. */
app.post('/login-activity', async (c) => {
  const { db } = await session(c);
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  const kind = shortText(body?.kind, 32);
  if (!loginEventKinds.has(kind) || kind === 'sign-in' || kind === 'failed') {
    return fail(c, 400, 'kind_invalid', 'That activity type cannot be reported by the app.');
  }
  const method = shortText(body?.method, 16) || null;
  const { error } = await db.rpc('login_event_record', {
    p_kind: kind,
    p_method: method,
    p_device_id: (c.req.header('X-Device-Id') ?? '').trim() || null,
  });
  if (error) {
    if (error.code === 'DS400') return fail(c, 400, 'kind_invalid', error.message);
    throw new HTTPException(500, { message: error.message, cause: 'login_event_write' });
  }
  return c.json({ recorded: true }, 201);
});

// ---------- Wallet (saved Mobile Money numbers) (W6) --------------------
// `saved_wallet_numbers` has existed since phase 2 with own-row RLS; the app now
// reads and writes it through here so the server is the record of truth.

app.get('/wallet/numbers', async (c) => {
  const { db } = await session(c);
  const { data, error } = await db
    .from('saved_wallet_numbers')
    .select('id, label, network, phone, is_default, created_at')
    .order('created_at', { ascending: false });
  if (error) throw new HTTPException(500, { message: error.message, cause: 'wallet_read' });
  return c.json({
    numbers: (data ?? []).map((row) => ({
      id: row.id,
      label: row.label ?? null,
      network: row.network,
      phone: row.phone,
      isDefault: row.is_default,
      createdAt: row.created_at,
    })),
  });
});

app.post('/wallet/numbers', async (c) => {
  const { db, profile } = await session(c);
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  const network = shortText(body?.network, 16).toUpperCase();
  const phone = shortText(body?.phone, 16);
  const label = shortText(body?.label, 60) || null;
  if (network !== 'MTN' && network !== 'AIRTEL') {
    return fail(c, 400, 'network_invalid', 'network must be MTN or Airtel.');
  }
  const dbNetwork = network === 'AIRTEL' ? 'Airtel' : 'MTN';
  if (!/^07[0-9]{8}$/.test(phone)) {
    return fail(c, 400, 'phone_invalid', 'phone must be a 10-digit number starting with 07.');
  }
  // Payment numbers are unverified but not unlimited: the cap keeps one account
  // from filling the table with lines it can never approve a prompt on.
  const { count: saved } = await db
    .from('saved_wallet_numbers')
    .select('id', { count: 'exact', head: true });
  if ((saved ?? 0) >= 10) {
    return fail(
      c,
      409,
      'wallet_limit',
      "You've reached the limit of saved payment numbers. Remove one to add another.",
    );
  }
  const { data, error } = await db
    .from('saved_wallet_numbers')
    .insert({ user_id: profile.id, network: dbNetwork, phone, label, is_default: false })
    .select('id, label, network, phone, is_default, created_at')
    .single();
  if (error) {
    if (error.code === '23505') return fail(c, 409, 'duplicate', 'That number is already saved.');
    throw new HTTPException(500, { message: error.message, cause: 'wallet_write' });
  }
  return c.json(
    {
      number: {
        id: data.id,
        label: data.label ?? null,
        network: data.network,
        phone: data.phone,
        isDefault: data.is_default,
        createdAt: data.created_at,
      },
    },
    201,
  );
});

app.delete('/wallet/numbers/:id', async (c) => {
  const { db } = await session(c);
  const id = c.req.param('id');
  const { error, count } = await db
    .from('saved_wallet_numbers')
    .delete({ count: 'exact' })
    .eq('id', id);
  if (error) throw new HTTPException(500, { message: error.message, cause: 'wallet_delete' });
  if (!count) return fail(c, 404, 'not_found', 'That saved number does not exist.');
  return c.json({ deleted: true });
});

// ---------- Reviews --------------------------------------------------

const reviewStars = (value: unknown): number | undefined => {
  const stars = Math.round(Number(value));
  return Number.isFinite(stars) && stars >= 1 && stars <= 5 ? stars : undefined;
};

const initialsOf = (name: string | null | undefined): string => {
  if (!name) return 'Gabfix customer';
  return (
    name
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || 'GC'
  );
};

/**
 * P21/P27f: rate a completed booking. `jobStars` rates the service, `cleanerStars`
 * rates the technician who did the work; the comment is stored on the service row.
 * Repeat-safe: a second submit updates the same row rather than adding another.
 */
const REVIEW_MEDIA_BUCKET = 'review-media';
const REVIEW_PHOTO_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};
const REVIEW_PHOTO_MAX = 3;
const REVIEW_PHOTO_MAX_BYTES = 5 * 1024 * 1024;

/**
 * Signed upload links for review photos. The bucket is private; the client PUTs the
 * file, then sends the returned `path`s with the rating. Paths are scoped to the
 * customer and booking, and the review route re-checks that prefix before storing them.
 */
app.post('/bookings/:id/reviews/photos', async (c) => {
  const { profile } = await session(c);
  const body = (await c.req.json().catch(() => null)) as { photos?: unknown } | null;
  const photos = Array.isArray(body?.photos) ? body.photos : [];
  if (photos.length === 0) return fail(c, 400, 'photos_required', 'Choose a photo to attach.');
  if (photos.length > REVIEW_PHOTO_MAX) {
    return fail(c, 400, 'too_many_photos', `Attach up to ${REVIEW_PHOTO_MAX} photos.`);
  }

  const booking = await bookingByReferenceOrId(c.req.param('id'));
  if (!booking) return fail(c, 404, 'not_found', 'That booking was not found.');
  if (booking.customer_id !== profile.id) {
    return fail(c, 403, 'forbidden', 'That booking belongs to another customer.');
  }
  if (booking.status !== 'completed') {
    return fail(c, 409, 'review_not_open', 'You can add photos once the job is completed.');
  }

  const uploads: { path: string; uploadUrl: string }[] = [];
  for (const raw of photos) {
    const entry = raw as { contentType?: unknown; bytes?: unknown } | null;
    const contentType = typeof entry?.contentType === 'string' ? entry.contentType.toLowerCase() : '';
    const ext = REVIEW_PHOTO_TYPES[contentType];
    if (!ext) return fail(c, 400, 'photo_type', 'Photos must be JPEG, PNG or WebP.');
    const bytes = Number(entry?.bytes);
    if (!Number.isFinite(bytes) || bytes <= 0) {
      return fail(c, 400, 'photo_size', 'That photo could not be read.');
    }
    if (bytes > REVIEW_PHOTO_MAX_BYTES) {
      return fail(c, 400, 'photo_too_large', 'Photos must be 5 MB or smaller.');
    }

    const path = `${profile.id}/${booking.id}/${crypto.randomUUID()}.${ext}`;
    const { data, error } = await admin.storage.from(REVIEW_MEDIA_BUCKET).createSignedUploadUrl(path);
    if (error) throw new HTTPException(500, { message: error.message, cause: 'review_photo_target' });
    uploads.push({ path, uploadUrl: absoluteStorageUrl(data.signedUrl) });
  }

  return c.json({ uploads }, 201);
});

app.post('/bookings/:id/reviews', async (c) => {
  const { db, profile } = await session(c);
  const body = (await c.req.json().catch(() => ({}))) as {
    jobStars?: unknown;
    cleanerStars?: unknown;
    comment?: unknown;
    photoPaths?: unknown;
  };
  const jobStars = reviewStars(body?.jobStars);
  const cleanerStars = reviewStars(body?.cleanerStars);
  const comment =
    typeof body?.comment === 'string' ? body.comment.trim().slice(0, 1000) : '';
  if (!jobStars && !cleanerStars) {
    return fail(c, 400, 'rating_required', 'Choose a star rating.');
  }

  const booking = await bookingByReferenceOrId(c.req.param('id'));
  if (!booking) return fail(c, 404, 'not_found', 'That booking was not found.');
  if (booking.customer_id !== profile.id) {
    return fail(c, 403, 'forbidden', 'That booking belongs to another customer.');
  }
  if (booking.status !== 'completed') {
    return fail(c, 409, 'review_not_open', 'You can rate a booking once the job is completed.');
  }

  // Only paths inside this customer's folder for this booking are accepted.
  const photoPrefix = `${profile.id}/${booking.id}/`;
  const photoPaths = (Array.isArray(body?.photoPaths) ? body.photoPaths : [])
    .filter((path): path is string => typeof path === 'string')
    .filter((path) => path.startsWith(photoPrefix) && !path.includes('..'))
    .slice(0, REVIEW_PHOTO_MAX);

  const [{ data: items }, { data: assignments }] = await Promise.all([
    admin.from('booking_items').select('service_id').eq('booking_id', booking.id).limit(1),
    admin
      .from('job_assignments')
      .select('technician_id, status')
      .eq('booking_id', booking.id)
      .neq('status', 'removed')
      .limit(1),
  ]);
  const serviceId = items?.[0]?.service_id ?? null;
  const technicianId = assignments?.[0]?.technician_id ?? null;

  const targets: {
    target_type: 'service' | 'technician';
    service_id: string | null;
    technician_id: string | null;
    rating: number;
    comment: string | null;
    photo_paths?: string[];
  }[] = [];
  if (jobStars && serviceId) {
    targets.push({
      target_type: 'service',
      service_id: serviceId,
      technician_id: null,
      rating: jobStars,
      comment: comment || null,
      photo_paths: photoPaths,
    });
  }
  if (cleanerStars && technicianId) {
    targets.push({
      target_type: 'technician',
      service_id: null,
      technician_id: technicianId,
      rating: cleanerStars,
      comment: null,
    });
  }
  if (targets.length === 0) {
    return fail(c, 409, 'review_unavailable', 'There is nothing to rate on this booking yet.');
  }

  // One row per target per booking (the app's store behaves the same way): a repeat
  // submit reports the rating already on file instead of writing a second one.
  let created = false;
  let storedJobStars: number | null = null;
  let storedCleanerStars: number | null = null;

  for (const target of targets) {
    const match = db
      .from('reviews')
      .select('id, rating')
      .eq('booking_id', booking.id)
      .eq('customer_id', profile.id)
      .eq('target_type', target.target_type);
    const { data: existing } = target.service_id
      ? await match.eq('service_id', target.service_id).maybeSingle()
      : await match.eq('technician_id', target.technician_id as string).maybeSingle();

    if (existing) {
      if (target.target_type === 'service') storedJobStars = Number(existing.rating);
      else storedCleanerStars = Number(existing.rating);
      continue;
    }

    const { error } = await db.from('reviews').insert({
      booking_id: booking.id,
      customer_id: profile.id,
      ...target,
    });
    if (error) throw new HTTPException(400, { message: error.message, cause: 'review_write' });
    created = true;
    if (target.target_type === 'service') storedJobStars = target.rating;
    else storedCleanerStars = target.rating;
  }

  return c.json(
    {
      review: {
        bookingId: booking.id,
        jobStars: storedJobStars ?? jobStars ?? null,
        cleanerStars: storedCleanerStars ?? cleanerStars ?? null,
        comment,
      },
    },
    created ? 201 : 200,
  );
});

/** Public P21 feed: the ratings and comments for one service, with their summary. */
app.get('/services/:slug/reviews', async (c) => {
  const limit = Math.min(Math.max(Number(c.req.query('limit') ?? 10) || 10, 1), 50);
  const { data: service, error: serviceError } = await admin
    .from('services')
    .select('id, name, slug')
    .eq('slug', c.req.param('slug'))
    .maybeSingle();
  if (serviceError) throw new HTTPException(500, { message: serviceError.message, cause: 'service_read' });
  if (!service) return fail(c, 404, 'not_found', 'That service is not available.');

  // The summary counts every rating, so it stays correct as the list pages.
  const { data: ratings, error: ratingsError } = await admin
    .from('reviews')
    .select('rating')
    .eq('service_id', service.id)
    .eq('target_type', 'service');
  if (ratingsError) throw new HTTPException(500, { message: ratingsError.message, cause: 'reviews_read' });

  const allRatings = (ratings ?? []).map((row) => Number(row.rating));
  const distribution = [0, 0, 0, 0, 0];
  let total = 0;
  for (const rating of allRatings) {
    distribution[rating - 1] += 1;
    total += rating;
  }

  // Keyset cursor `created_at|id` so a page cannot skip or repeat a row while new
  // reviews arrive; the id breaks ties when two reviews share a timestamp.
  let pageQuery = admin
    .from('reviews')
    .select('id, rating, comment, created_at, photo_paths, profiles(full_name)')
    .eq('service_id', service.id)
    .eq('target_type', 'service')
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(limit + 1);

  const cursor = (c.req.query('cursor') ?? '').trim();
  if (cursor) {
    const [at, id] = cursor.split('|');
    if (at && id) {
      pageQuery = pageQuery.or(`created_at.lt."${at}",and(created_at.eq."${at}",id.lt."${id}")`);
    }
  }

  const { data, error } = await pageQuery;
  if (error) throw new HTTPException(500, { message: error.message, cause: 'reviews_read' });

  const rows = data ?? [];
  const hasMore = rows.length > limit;
  const pageRows = rows.slice(0, limit);

  // Photos live in a private bucket; the API signs a short-lived read for each one.
  const paths = pageRows.flatMap((row) => (Array.isArray(row.photo_paths) ? row.photo_paths : []));
  const signed = new Map<string, string>();
  if (paths.length > 0) {
    const { data: links } = await admin.storage.from(REVIEW_MEDIA_BUCKET).createSignedUrls(paths, 60 * 60);
    for (const link of links ?? []) {
      if (link.signedUrl) signed.set(link.path, absoluteStorageUrl(link.signedUrl));
    }
  }

  const reviews = pageRows.map((row) => {
    const author = row.profiles as { full_name?: string | null } | null;
    const photoPaths = Array.isArray(row.photo_paths) ? row.photo_paths : [];
    return {
      rating: Number(row.rating),
      comment: row.comment ?? '',
      createdAt: row.created_at,
      author: initialsOf(author?.full_name),
      photos: photoPaths
        .map((path: string) => signed.get(path))
        .filter((url): url is string => Boolean(url)),
    };
  });

  const last = pageRows.at(-1);
  return c.json({
    service: { id: service.id, slug: service.slug, name: service.name },
    summary: {
      count: allRatings.length,
      average: allRatings.length ? Math.round((total / allRatings.length) * 10) / 10 : 0,
      distribution,
    },
    reviews,
    hasMore,
    nextCursor: hasMore && last ? `${last.created_at}|${last.id}` : null,
  });
});

// ---------- K1: promos and referrals ---------------------------------

/** Active dashboard promos for the caller, or for an anonymous visitor. */
async function dashboardPromos(viewer: Session | null) {
  const { data, error } = await admin
    .from('promo_codes')
    .select('id, code, title, caption, kind, value, scope, service_category, service_slugs, per_customer_limit, active, show_on_dashboard, expires_at, starts_at, created_at, promo_redemptions(count)')
    .eq('show_on_dashboard', true)
    .eq('active', true)
    .order('sort_order', { ascending: true });
  if (error) throw new HTTPException(500, { message: error.message, cause: 'promos_read' });
  const rows = data ?? [];

  // A signed-in customer stops seeing a code once they have used it up. The
  // desk and anonymous visitors are not filtered.
  const mine = new Map<string, number>();
  if (viewer && rows.length > 0) {
    const { data: redemptions, error: redemptionError } = await admin
      .from('promo_redemptions')
      .select('promo_id')
      .eq('customer_id', viewer.profile.id)
      .in('promo_id', rows.map((row) => row.id));
    if (redemptionError) throw new HTTPException(500, { message: redemptionError.message, cause: 'promo_redemptions_read' });
    for (const redemption of redemptions ?? []) {
      mine.set(redemption.promo_id, (mine.get(redemption.promo_id) ?? 0) + 1);
    }
  }

  const promos = rows
    .filter((row) => !viewer || (mine.get(row.id) ?? 0) < Number(row.per_customer_limit ?? 1))
    .map((row) => ({
      id: row.id,
      code: row.code,
      title: row.title,
      caption: row.caption,
      kind: row.kind,
      value: Number(row.value),
      scope: row.scope,
      serviceCategory: row.service_category,
      serviceSlugs: row.service_slugs ?? [],
      // Kept for the app's "use this promo" shortcut; null means any service.
      serviceSlug: row.scope === 'services' ? (row.service_slugs?.[0] ?? null) : null,
      active: !!row.active,
      showOnDashboard: !!row.show_on_dashboard,
      expiresAt: row.expires_at,
      uses: typeof row.promo_redemptions === 'number' ? row.promo_redemptions : 0,
    }));
  return promos;
}

/** GET /promos – active dashboard promos (anonymous, or scoped to the caller). */
app.get('/promos', async (c) =>
  c.json({ promos: await dashboardPromos(await optionalSession(c)) }),
);

/** GET /promos/:code – eligibility for a draft subtotal/service. */
app.get('/promos/:code', async (c) => {
  const code = c.req.param('code');
  const { subtotal, serviceSlug } = c.req.query();
  const amount = Number(subtotal ?? 0);
  const viewer = await optionalSession(c);
  const { data, error } = await admin
    .from('promo_codes')
    .select('id, code, title, kind, value, scope, service_category, service_slugs, max_redemptions, per_customer_limit, starts_at, expires_at, active')
    .eq('code', code.toUpperCase())
    .maybeSingle();
  if (error) throw new HTTPException(500, { message: error.message, cause: 'promo_read' });
  if (!data) return c.json({ valid: false, code, reason: 'promo_invalid' });
  const spec = data;

  const [{ count }, { count: mine }] = await Promise.all([
    admin.from('promo_redemptions').select('id', { count: 'exact', head: true }).eq('promo_id', spec.id),
    viewer
      ? admin
          .from('promo_redemptions')
          .select('id', { count: 'exact', head: true })
          .eq('promo_id', spec.id)
          .eq('customer_id', viewer.profile.id)
      : Promise.resolve({ count: 0 }),
  ]);

  let reason = 'ok';
  if (!spec.active) reason = 'promo_paused';
  else if (new Date(spec.starts_at) > new Date()) reason = 'promo_not_started';
  else if (spec.expires_at && new Date(spec.expires_at) < new Date()) reason = 'promo_expired';
  else if (!(await promoScopeMatches(spec, serviceSlug ?? ''))) reason = 'promo_wrong_service';
  else if (spec.max_redemptions !== null && (count ?? 0) >= spec.max_redemptions) {
    reason = 'promo_redeemed_out';
  } else if (viewer && Number(spec.per_customer_limit) > 0 && (mine ?? 0) >= Number(spec.per_customer_limit)) {
    reason = 'promo_per_customer';
  }

  const discount =
    reason !== 'ok' || amount <= 0
      ? 0
      : spec.kind === 'percent'
        ? Math.min(Math.round((amount * Number(spec.value)) / 100), amount)
        : Math.min(Number(spec.value), amount);
  if (reason === 'ok' && amount > 0 && discount < 1) reason = 'promo_too_small';

  return c.json({
    valid: reason === 'ok',
    code: spec.code,
    title: spec.title,
    discount,
    reason,
  });
});

/** POST /referrals/redeem – customer enters a friend's code. */
app.post('/referrals/redeem', async (c) => {
  const body = (await c.req.json().catch(() => null)) as { code?: unknown } | null;
  const code = typeof body?.code === 'string' ? body.code : '';
  const { profile: current } = await session(c);
  const gate = phoneGate(c, current);
  if (gate) return gate;
  const { data, error } = await admin.rpc('referral_claim', {
    p_code: code,
    p_customer: current.id,
  }).single();
  if (error) throw new HTTPException(500, { message: error.message, cause: 'referral_claim' });
  return c.json({ found: !!data.found, referralId: data.referral_id, stage: data.stage, message: data.message });
});

/** GET /referrals – own code, the referral list, credit ledger. */
app.get('/referrals', async (c) => {
  const { profile: current } = await session(c);
  await admin.rpc('referral_assign_code', { p_profile_id: current.id });
  const [code, referrals, credits] = await Promise.all([
    admin.from('profiles').select('referral_code').eq('id', current.id).maybeSingle(),
    admin.from('referrals').select('id, code, status, reward_amount, created_at, joined_at, rewarded_at, invitee_id, invitee_phone')
      .eq('referrer_id', current.id)
      .order('created_at', { ascending: false }),
    admin.from('referral_credits').select('id, amount, kind, note, created_at')
      .eq('profile_id', current.id)
      .order('created_at', { ascending: false }),
  ]);
  if (code.error && !code.error?.message?.includes('not found')) {
    throw new HTTPException(500, { message: code.error.message, cause: 'profile_read' });
  }
  // Referred friends are shown by name with a masked phone; the app never receives
  // the full number.
  const referralRows = referrals?.data ?? [];
  const inviteeIds = [...new Set(referralRows.map((row) => row.invitee_id).filter(Boolean))] as string[];
  const inviteeRes = inviteeIds.length
    ? await admin.from('profiles').select('id, full_name, phone').in('id', inviteeIds)
    : { data: [] as { id: string; full_name: string; phone: string | null }[], error: null };
  const inviteeById = new Map((inviteeRes.data ?? []).map((row) => [row.id, row]));
  const stageFor = (status: string) =>
    status === 'rewarded' ? 'rewards' : status === 'completed' ? 'booked' : status === 'joined' ? 'joined' : 'invited';
  const maskPhone = (phone: string | null | undefined) => {
    const digits = (phone ?? '').replace(/\D/g, '');
    if (digits.length < 4) return '';
    return `${digits.slice(0, 3)}•••••${digits.slice(-2)}`;
  };
  return c.json({
    code: (code.data as any)?.referral_code ?? '',
    referrals: referralRows.map((r) => {
      const invitee = r.invitee_id ? inviteeById.get(r.invitee_id) : undefined;
      return {
        id: r.id,
        code: r.code,
        status: r.status,
        stage: stageFor(r.status),
        name: invitee?.full_name ?? 'Friend',
        phoneMasked: maskPhone(invitee?.phone ?? r.invitee_phone),
        rewardAmount: r.reward_amount ?? 0,
        rewardUGX: Number(r.reward_amount ?? 0),
        joinedAt: r.joined_at ?? r.created_at,
        joinedAtISO: r.joined_at ?? r.created_at,
        rewardedAt: r.rewarded_at,
      };
    }),
    credits: (credits?.data ?? []).map((x) => ({
      id: x.id,
      amount: Number(x.amount),
      kind: x.kind,
      note: x.note,
      createdAt: x.created_at,
    })),
  });
});

app.get('/referrals/:code', async (c) => {
  const code = c.req.param('code').toUpperCase();
  const { data, error } = await admin
    .from('profiles')
    .select('full_name')
    .eq('referral_code', code)
    .maybeSingle();
  if (error) throw new HTTPException(500, { message: error.message, cause: 'referral_read' });
  return c.json(data ? { code, name: data.full_name } : null);
});
app.notFound((c) => fail(c, 404, 'not_found', 'That endpoint does not exist.'));

app.onError((error, c) => {
  if (error instanceof HTTPException) {
    const cause = typeof error.cause === 'string' ? error.cause : 'request_failed';
    return fail(c, error.status, cause, error.message);
  }
  console.error('[api] unhandled', error);
  return fail(c, 500, 'internal_error', 'Something went wrong. Please try again.');
});

Deno.serve(app.fetch);
