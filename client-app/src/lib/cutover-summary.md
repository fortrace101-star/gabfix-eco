# Track 1 / Track 2 end-to-end closure (this session)

This note records what “end to end through the Hono `api`” means for the customer app now,
and what is still local or mock-gated.

## What is wired end to end today

When `EXPO_PUBLIC_API_BASE_URL` is configured, the following flows go through the real API
and are already end to end at code level:

- Auth: login, register, OTP request/verify, refresh — all live in Hono and called by
  `src/lib/api/auth.ts`. The session store (`src/store/session.ts`) uses the auth bridge
  for token + refresh, and clears the image cache on sign out.
- Discovery: services, service categories, service detail (`/services/{slug}`), service
  content, search, availability, form definition (`/services/{slug}/form`) — all called
  by the discovery/availability/forms modules, with bundled fallbacks where the API is absent.
- Booking create (`POST /bookings`) — rejection routing wired to specific in-app states.
- My bookings list + server status/crew sync into the local store.
- Quotes: request (`POST /bookings` as requested), request list (`GET /quotes`), accept/decline
  (`POST /quotes/{id}/respond` — implemented in `src/lib/api/quotes.ts`, imported by
  `src/components/booking/server-quote-card.tsx` but not yet wired through the quote-received
  screen’s final confirmation — see Track 3).
- Support: open/close the support conversation (`GET /support/conversation` + `POST
  /support/messages`), contact options and contact screen all live and use the shared support
  config + booking context pre-fill.
- Booking chat: threads + messages (`GET /threads`, `GET /threads/{id}/messages`,
  `POST /threads/{id}/messages`), thread-level media upload (`POST /threads/{id}/media`),
  all called by `src/lib/api/chat.ts` + `src/store/messages.ts`.
- Media: signed targets (`POST /bookings/{id}/media/targets`), PUT to target, `/complete`,
  `/refresh`, `DELETE /media/{id}` — `src/lib/media-upload.ts` already uses signed targets
  and cuts over automatically when the API is configured.
- Referrals: own code + friends + credit ledger (`GET /referrals`), redeem friend’s code
  (`POST /referrals/redeem`).
- Promos: dashboard promos (`GET /promos`), validate a code at booking review
  (`/promos/{code}?subtotal=&serviceSlug=`).
- Push: device token registration (`POST /device-tokens`), including account-change
  reassignment.
- Account: deletion status (`GET /account/deletion`) and account delete (`POST /account/delete`).
- Tracking: polling fallback (`GET /bookings/{id}/tracking`) for P15c when the WS is absent.

## What is still local or mock-gated

- Demo assignment/completion paths: derivation of `assignAtISO`, schedule of the assignment
  reminder, `pickAssignee`/`processDueAssignments`, and the “Mark job complete (demo)” button
  are explicitly behind `mock.assignment.enabled` / `mock.completion.enabled` / the `__DEV__`
  guard. Both flags are off today. This is intentional: assignment and completion are desk
  actions.
- Quote accept/decline: the API route exists and `respondToQuote` is implemented in
  `src/lib/api/quotes.ts`, but the quote-received screen does not yet land the customer on the
  server quote state (price, options, accept/decline) end to end. → Track 3.
- Receipts: `GET /bookings/{id}/receipt` exists in Hono, but there is no client receipts module
  and the wallet/receipt screens still render from the local store. → Track 3.
- Payments: the intent lifecycle + polling + provider webhook exist in Hono, but there is no
  dedicated client module (`src/lib/api/payments.ts`) and the wallet / payment screens
  (P13, P27b) are not wired to it. → Track 3.
- Wallet: reads from the local store only so far; the plan is to read from the server payment
  ledger + receipts once payments/receipts modules exist. → Track 3.
- Devices/sessions panel (P30): Supabase Auth owns sessions; there is no client device/session
  list read path and no server session-revoke call beyond what Supabase Auth already does.
  → Track 3 (small).

## Where to look

- Single source-of-truth client inventory: `src/lib/api/cutover-inventory.ts`.
- Explicit mock-gated branches: `src/lib/mock-gated.ts`.
- Remaining mock flag definitions: `src/config/mock.ts`.

This note is a summary, not runtime behavior. The inventory is the source of truth.
