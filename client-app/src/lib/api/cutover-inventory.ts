/**
 * API cutover inventory — single source of truth for what the client runs against the
 * Hono `api` when `EXPO_PUBLIC_API_BASE_URL` is configured, and what it falls back to
 * when it is not.
 *
 * Rule: a row is "API-backed" only when the client module actually calls the named route
 * through `apiRequest` (or the auth batch) when `hasApiBaseUrl` is true. "Local fallback"
 * is what the app shows when the API is not configured, or when the route still returns
 * local/mock data today.
 *
 * This file is documentation, not runtime. It exists so Track 1/2 "end to end" has one
 * place to read and one place to update, rather than hunting for `hasApiBaseUrl` branches
 * across every module.
 *
 * Source of truth for the backend role of each route: `backend/supabase/functions/api/index.ts`.
 * Client module that owns the call: listed per row.
 */

type RouteStatus = {
  clientModule: string;
  route: string;
  method: string;
  whenApiConfigured: string;
  whenApiNotConfigured: string;
  notes: string;
};

/**
 * Ordered by how often the app touches the route during a normal customer journey.
 * Rows marked "partial" are implemented on one side (client or backend) but not yet a
 * clean end-to-end flow; rows marked "local only" are the open Track 3 items.
 */
export const apiCutoverInventory: readonly RouteStatus[] = [
  // ---- Auth / session ----
  {
    clientModule: 'src/lib/api/auth.ts',
    route: '/auth/login',
    method: 'POST',
    whenApiConfigured: 'calls Hono route',
    whenApiNotConfigured: 'local mock returns Aisha + mock tokens after 700 ms',
    notes: 'Phone/email + password. Hono normalizes 07/7/+2567 and resolves phone logins by email.',
  },
  {
    clientModule: 'src/lib/api/auth.ts',
    route: '/auth/register',
    method: 'POST',
    whenApiConfigured: 'calls Hono route',
    whenApiNotConfigured: 'local mock returns { ok: true } after 700 ms',
    notes: 'One active account per 07 number; email defaults to {phone}@phone.gabfix.ug when none supplied.',
  },
  {
    clientModule: 'src/lib/api/auth.ts',
    route: '/auth/otp/request',
    method: 'POST',
    whenApiConfigured: 'calls Hono route',
    whenApiNotConfigured: 'local mock returns { ok: true } after 400 ms',
    notes: 'No SMS provider yet (D12). Local/dev echoes debugCode so the verify screen can show it in __DEV__.',
  },
  {
    clientModule: 'src/lib/api/auth.ts',
    route: '/auth/otp/verify',
    method: 'POST',
    whenApiConfigured: 'calls Hono route',
    whenApiNotConfigured: 'local mock accepts "0000" rejects others; returns mock session',
    notes: 'Auth batch is live locally: login/register/otp request/verify/refresh all exist in Hono.',
  },
  {
    clientModule: 'src/lib/api/auth.ts',
    route: '/auth/refresh',
    method: 'POST',
    whenApiConfigured: 'calls Hono route',
    whenApiNotConfigured: 'local mock returns { accessToken: "mock-access-token" } after 200 ms',
    notes: 'Wired through session bridge in src/store/session.ts.',
  },
  {
    clientModule: 'src/store/session.ts',
    route: '/me (session-normalized)',
    method: 'GET',
    whenApiConfigured: 'auth is normalized by Hono; client reads profile from session bridge + /me shape',
    whenApiNotConfigured: 'local mock session shape (mock-user)',
    notes: 'Client session store is the authority for tokens/refresh; Supabase Auth owns credentials server-side.',
  },

  // ---- Discovery / catalogue ----
  {
    clientModule: 'src/lib/api/discovery.ts (getServices)',
    route: '/services',
    method: 'GET',
    whenApiConfigured: 'calls Hono route; categories may arrive with services',
    whenApiNotConfigured: 'bundled activeServices from src/config/services.ts',
    notes: 'Specified (client + contract) end to end. Bundled fallback kept.',
  },
  {
    clientModule: 'src/lib/api/discovery.ts (getServiceCategories)',
    route: '/service-categories',
    method: 'GET',
    whenApiConfigured: 'calls Hono route; filters inactive',
    whenApiNotConfigured: 'bundled serviceCategories from src/config/service-categories.ts',
    notes: 'Specified end to end. Tab chips come from this response when the API sends it.',
  },
  {
    clientModule: 'src/lib/api/discovery.ts (getService)',
    route: '/services/{slug}',
    method: 'GET',
    whenApiConfigured: 'calls Hono route; falls back to bundled serviceBySlug(slug)',
    whenApiNotConfigured: 'bundled serviceBySlug(slug)',
    notes: 'Bundled fallback kept. Service detail content also uses getServiceContent().',
  },
  {
    clientModule: 'src/lib/api/service-content.ts (getServiceContent)',
    route: '/services/{slug} (content field)',
    method: 'GET',
    whenApiConfigured: 'calls Hono route; merges API content into bundled/service-content copy',
    whenApiNotConfigured: 'bundled serviceContentBySlug(slug)',
    notes: 'P7 consumes content only today; includes/excludes/faqs are merged, not cast.',
  },
  {
    clientModule: 'src/lib/api/discovery.ts (searchServices)',
    route: '/search?q=',
    method: 'GET',
    whenApiConfigured: 'calls Hono route',
    whenApiNotConfigured: 'bundled catalogue filtered by name/tagline/tag',
    notes: 'Specified end to end. No aggregator/Places yet (Open items 15-18).',
  },
  {
    clientModule: 'src/lib/api/availability.ts (getAvailability)',
    route: '/availability?service=&date=',
    method: 'GET',
    whenApiConfigured: 'calls Hono route; optional cleanerId for "book same cleaner"',
    whenApiNotConfigured: 'localSlots: every hour 07:00-17:00, all bookable',
    notes: 'Specified end to end. Bookings are not tied to technician availability; the Hono route offers every hour 07:00-17:00 (3-hour same-day lead).',
  },
  {
    clientModule: 'src/lib/api/forms.ts (loadFormDefinition)',
    route: '/services/{slug}/form',
    method: 'GET',
    whenApiConfigured: 'calls Hono route; cached 24 h per service in AsyncStorage',
    whenApiNotConfigured: 'no API path; returned null (scope uses bundled schemaFor())',
    notes: 'Caches id/version; 409 form_version_stale clears cache. Specified end to end.',
  },

  // ---- Booking ----
  {
    clientModule: 'src/lib/api/bookings.ts (createBooking)',
    route: '/bookings',
    method: 'POST',
    whenApiConfigured: 'calls Hono route with idempotency key; server-priced breakdown returned',
    whenApiNotConfigured: 'local booking id + local price(draft)',
    notes: 'Specified end to end. Rejection routing now in P12: slot_unavailable/time_required/time_in_past/address_required/form_version_stale/invalid_form_answers/invalid_media/service_unavailable routed to specific in-app states.',
  },
  {
    clientModule: 'src/lib/api/bookings.ts (fetchMyBookings)',
    route: '/bookings',
    method: 'GET',
    whenApiConfigured: 'calls Hono route; ledger totalled over service role (paidTotal, cashPaid, cashPaidAt, assignments)',
    whenApiNotConfigured: 'returns [] (bookings store is local until synced)',
    notes: 'Specified end to end. syncBookingsFromServer() pulls server status + crew into the local store; imported bookings also added.',
  },
  {
    clientModule: 'src/lib/api/bookings.ts (fetchBookingReceipt)',
    route: '/bookings/{id}/receipt',
    method: 'GET',
    whenApiConfigured: 'calls Hono route; returns null on error (local copy is fallback)',
    whenApiNotConfigured: 'returns null (no receipt from API)',
    notes: 'Route exists in Hono. Client module calls it, but wallet/receipt screens still render from local store — Track 3 gap (implement receipts module + wire wallet/receipts).',
  },
  {
    clientModule: 'src/lib/api/bookings.ts (recordBookingPayment)',
    route: '/bookings/{id}/payments/intents + /payments/intents/:id',
    method: 'POST + GET',
    whenApiConfigured: 'registers intent, polls until settled/expired (20 s deadline), returns RecordedBookingPayment or null',
    whenApiNotConfigured: 'returns null',
    notes: 'Intent/polling/webhook routes exist in Hono. Client module types exist here, but there is no dedicated src/lib/api/payments.ts and wallet/P13/P27b are not wired to it — Track 3 gap.',
  },
  {
    clientModule: 'src/lib/api/bookings.ts (media targets/complete/refresh/delete)',
    route: '/bookings/{id}/media/{mediaId}/{targets,complete,refresh} + DELETE',
    method: 'POST + DELETE',
    whenApiConfigured: 'signed targets issued by POST /bookings/:id/media/targets; PUT to target; /complete; /refresh on expiry/fail; DELETE',
    whenApiNotConfigured: 'local finalizeDraftMedia (files moved, marked uploaded)',
    notes: 'Specified end to end. media-upload.ts already uses signed targets and cuts over automatically when hasApiBaseUrl is true. Mock fail flag EXPO_PUBLIC_MOCK_UPLOAD_FAIL only applies when no API base.',
  },

  // ---- Quote ----
  {
    clientModule: 'src/lib/api/quotes.ts (fetchMyQuoteRequests)',
    route: '/quotes',
    method: 'GET',
    whenApiConfigured: 'calls Hono route; enriched with booking ref/status/address/service/crew/inspection',
    whenApiNotConfigured: 'returns []',
    notes: 'Specified end to end. Requests tab renders from this.',
  },
  {
    clientModule: 'src/lib/api/quotes.ts (submitQuoteRequest)',
    route: '/bookings (as requested)',
    method: 'POST',
    whenApiConfigured: 'creates booking status requested + quote row via POST /bookings',
    whenApiNotConfigured: 'local quote request (local booking id)',
    notes: 'Specified end to end. Quote note + "Get a quote" bar shown for quote-mode services.',
  },
  {
    clientModule: 'src/lib/api/quotes.ts (respondToQuote) + src/components/booking/server-quote-card.tsx',
    route: '/quotes/{id}/respond',
    method: 'POST',
    whenApiConfigured: 'calls Hono route; accept confirms booking + prices it + applies promo; decline marks declined',
    whenApiNotConfigured: 'no API path; quote screen ends on local "Quote requested" confirmation',
    notes: 'End to end and contract-tested: respondToQuote implemented + server-quote-card calls it; quote-received screen now points the customer at Bookings -> Accept quote / Decline. Backend route RLS-scoped; contract test drives a quote to quoted and accepts it with promo applied.',
  },

  // ---- Support ----
  {
    clientModule: 'src/lib/api/support.ts (fetchSupportThread, sendSupportMessage)',
    route: '/support/conversation + /support/messages',
    method: 'GET + POST',
    whenApiConfigured: 'calls Hono route; one conversation per customer, messages scoped',
    whenApiNotConfigured: 'no API path; support chat is local seed (Gabfix Support thread)',
    notes: 'End to end and contract-tested: route creates conversation on first read, messages scoped per customer; contract test exercises conversation + messages + RLS.',
  },
  {
    clientModule: 'src/lib/api/support.ts (sendSupportMessage)',
    route: '/support/messages',
    method: 'POST',
    whenApiConfigured: 'calls Hono route; body + optional bookingId',
    whenApiNotConfigured: 'local optimistic send + demo reply after 550 ms',
    notes: 'Specified end to end. Contact options + booking-context prefill use shared support config.',
  },
  {
    clientModule: 'src/lib/api/chat.ts (fetchBookingThreads/fetchBookingMessages)',
    route: '/threads + /threads/{id}/messages',
    method: 'GET',
    whenApiConfigured: 'calls Hono route; booking chat threads + messages with signed media URLs',
    whenApiNotConfigured: 'no API path; support thread only (no seeded cleaner conversation)',
    notes: 'Specified end to end. Chat screen loads full history when opened.',
  },
  {
    clientModule: 'src/lib/api/chat.ts (sendBookingMessage)',
    route: '/threads/{id}/messages',
    method: 'POST',
    whenApiConfigured: 'calls Hono route; text + optional media',
    whenApiNotConfigured: 'local optimistic send + demo reply after 550 ms',
    notes: 'Specified end to end. Chat media upload uses signed PUT target from /threads/{id}/media.',
  },
  {
    clientModule: 'src/lib/api/chat.ts (requestChatMediaUpload)',
    route: '/threads/{id}/media',
    method: 'POST',
    whenApiConfigured: 'calls Hono route; signed PUT target under thread folder',
    whenApiNotConfigured: 'no API path; chat attachments fall back to local fail',
    notes: 'Specified end to end..messages store uses it for booking chats only.',
  },
  {
    clientModule: 'src/lib/api/chat.ts (requestChatMediaUpload)',
    route: '/threads/{id}/media',
    method: 'POST',
    whenApiConfigured: 'calls Hono route; signed PUT target under thread folder',
    whenApiNotConfigured: 'no API path; chat attachments fall back to local fail',
    notes: 'Specified end to end. messages store uses it for booking chats only.',
  },
  {
    clientModule: 'src/lib/api/chat.ts',
    route: '/bookings/{id}/chat/archive',
    method: 'POST',
    whenApiConfigured: 'calls Hono route; writes JSONL to chat-archives bucket, removes live thread',
    whenApiNotConfigured: 'no API path (no ERP complete flow in client today)',
    notes: 'Route exists. Called by ERP after complete_job; client does not call it in the customer journey today.',
  },

  // ---- Payments / wallet / receipts (Track 3 gaps) ----
  {
    clientModule: 'src/lib/api/payments.ts + src/lib/api/bookings.ts (recordBookingPayment)',
    route: '/bookings/{id}/payments/intents + /payments/intents/:id + /payments/webhook (provider)',
    method: 'POST + GET + POST',
    whenApiConfigured: 'calls Hono route; client module implements the intent lifecycle (createPaymentIntent, getPaymentIntent)',
    whenApiNotConfigured: 'returns null',
    notes: 'End to end and contract-tested: payment_intents table + payment_intent_settle/fail RPCs exist; fake gateway + signed webhook; contract test exercises create/retry/webhook/mismatch/fail/scoped reads. Wallet ledger still a local projection until a server payment store exists.',
  },
  {
    clientModule: 'src/lib/api/receipts.ts + src/lib/api/bookings.ts (fetchBookingReceipt)',
    route: '/bookings/{id}/receipt',
    method: 'GET',
    whenApiConfigured: 'calls Hono route; returns ServerReceipt; client module fetchReceipt is the first-class home',
    whenApiNotConfigured: 'returns null (no server receipt)',
    notes: 'End to end and contract-tested: receipt route RLS-scoped; contract test probes desk-issued receipts and owner-only read. Receipt screen reads server receipt via receipts.ts when the API is configured.',
  },

  // ---- Wallet / payments UI ----
  {
    clientModule: 'src/store/wallet.ts (queryTransactions, local)',
    route: 'local only today',
    method: '-',
    whenApiConfigured: 'no API-backed wallet read yet',
    whenApiNotConfigured: 'local wallet store + transaction search/filters',
    notes: 'Track 3 gap: wallet should read from server payment ledger + receipts once payments/receipts modules exist.',
  },

  // ---- Referrals ----
  {
    clientModule: 'src/lib/api/referrals.ts (fetchReferrals)',
    route: '/referrals',
    method: 'GET',
    whenApiConfigured: 'calls Hono route; code + friends (masked phone) + credit ledger',
    whenApiNotConfigured: 'returns null (local fallback removed; referral stage rows now from API)',
    notes: 'Specified end to end. /refer + /refer/[stage] read live data with empty local fallback.',
  },
  {
    clientModule: 'src/lib/api/referrals.ts (redeemReferralCode)',
    route: '/referrals/redeem',
    method: 'POST',
    whenApiConfigured: 'calls Hono route',
    whenApiNotConfigured: 'returns { found: false }',
    notes: 'Specified end to end.',
  },

  // ---- Promos ----
  {
    clientModule: 'src/lib/api/promos.ts (getDashboardPromos)',
    route: '/promos',
    method: 'GET',
    whenApiConfigured: 'calls Hono route; hides codes the caller used up',
    whenApiNotConfigured: 'returns []',
    notes: 'Specified end to end. Home/offers render from this.',
  },
  {
    clientModule: 'src/lib/api/promos.ts (validatePromo)',
    route: '/promos/{code}?subtotal=&serviceSlug=',
    method: 'GET',
    whenApiConfigured: 'calls Hono route; eligibility + discount + reason',
    whenApiNotConfigured: 'returns { valid: false, reason: "promo_not_configured" }',
    notes: 'Specified end to end. Used in booking review.',
  },

  // ---- Push / device ----
  {
    clientModule: 'src/lib/api/push.ts (registerDeviceToken)',
    route: '/device-tokens',
    method: 'POST',
    whenApiConfigured: 'calls Hono route; upsert by token, reassigns on account change',
    whenApiNotConfigured: 'no-op on web; native registers only on ios/android',
    notes: 'Specified end to end. Push delivery still needs a phone token (Track 5).',
  },
  {
    clientModule: 'none yet',
    route: 'device/session list + session revoke',
    method: '-',
    whenApiConfigured: 'Supabase Auth owns sessions; no client device/session read path yet',
    whenApiNotConfigured: 'local mock',
    notes: 'Track 3 gap (smaller): P30 devices/sessions still local mock. Could add a client read + server session/device list when the security backend lands.',
  },

  // ---- Account deletion ----
  {
    clientModule: 'src/lib/api/account.ts (fetchDeletionStatus)',
    route: '/account/deletion',
    method: 'GET',
    whenApiConfigured: 'calls Hono route; blockers (upcoming bookings, balance, disputes)',
    whenApiNotConfigured: 'no API path; delete-account would have no live blockers',
    notes: 'Specified end to end. delete-account opened in Expo web with live blockers.',
  },
  {
    clientModule: 'src/lib/api/account.ts (deleteAccount)',
    route: '/account/delete',
    method: 'POST',
    whenApiConfigured: 'calls Hono route; password confirmation against Supabase Auth, blanking, auth-user delete',
    whenApiNotConfigured: 'no API path',
    notes: 'Specified end to end (server-side). No device pass yet.',
  },

  // ---- Tracking (P15c) ----
  {
    clientModule: 'src/lib/api/tracking.ts (fetchTracking) + src/app/booking/[id]/track.tsx',
    route: '/bookings/{id}/tracking',
    method: 'GET',
    whenApiConfigured: 'calls Hono route; cleaner lat/lng + ETA + polyline when trackable',
    whenApiNotConfigured: 'returns null',
    notes: 'Specified end to end (polling fallback). track.tsx polls syncBookingsFromServer every 15 s and uses the live-tracking hook. WS feed and react-native-maps + map key still open (D21).',
  },

  // ---- Open-screen refresh / realtime into the app lifecycle ----
  {
    clientModule: 'src/app/booking/[id].tsx (focus + AppState + 60 s foreground timer) + src/app/booking/[id]/chat.tsx (4 s foreground timer) + src/store/messages.ts (syncBookingThreads/loadBookingMessages) + src/store/bookings.ts (syncBookingsFromServer)',
    route: 'open-screen lifecycle (no new API route; reuses bookings/chat routes above)',
    method: '-',
    whenApiConfigured: 'booking detail re-pulls server crew/assignment/status every minute while open and on focus + AppState active; chat thread re-loads messages every 4 s while open',
    whenApiNotConfigured: 'screens still render from local store; no server refresh',
    notes: 'End to end for the wired paths. booking detail: useFocusEffect pulls on view, AppState listener pulls on active, and a 60 s foreground timer re-syncs while mounted + API configured, cancelling on blur/unmount. Chat: chat/[threadId].tsx loads full history on open and polls loadThreadMessages every 4 s. messages store syncs server threads + support conversation + booking messages on the same routes as above.',
  },

  // ---- Places (D20-ish / Open item 19) ----
  {
    clientModule: 'src/lib/api/places.ts',
    route: 'Places/Map provider (not Gabfix API)',
    method: '-',
    whenApiConfigured: 'no Gabfix route; depends on chosen Places provider + key',
    whenApiNotConfigured: 'local fixture address search (Location_Fixtures.md, adapted without Places/map)',
    notes: 'Open item 19. Not a Gabfix API route; content/provider decision.',
  },
];

/**
 * Handy subset: routes the customer app actually calls during a normal journey, in journey
 * order, with the current end-to-end state. Use this when reporting "what's wired vs not".
 */
export const customerJourneyRoutes = apiCutoverInventory.filter(
  (row) =>
    row.whenApiConfigured === 'calls Hono route' ||
    row.route.startsWith('/bookings/{id}/receipt') ||
    row.route.startsWith('/bookings/{id}/payments/intents') ||
    row.route.startsWith('/quotes/{id}/respond') ||
    row.route.startsWith('/support/'),
);

/**
 * Routes that are still "not end to end" on the client side — implemented on one side but
 * not yet flowing through both client and backend in a real journey.
 */
export const notYetEndToEnd = apiCutoverInventory.filter((row) => row.whenApiConfigured === 'partial');

/**
 * Routes still "local only" on the client side — the open Track 3 items.
 */
export const localOnly = apiCutoverInventory.filter((row) => row.whenApiConfigured === 'local only');
