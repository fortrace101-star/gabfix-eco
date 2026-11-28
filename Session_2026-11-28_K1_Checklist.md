# Session 2026-11-28 — K1 promos and referrals

Legend: `[x]` built and checked · `[~]` built, runtime not checked · `[ ]` open.

## Scope

Close K1 from the final implementation phase: desk-managed promo codes, dashboard visibility,
redemption at booking, and a per-customer referral code with credit settlement on the friend's first
completed booking. D11 (promo/referral business rules, payout rail) remains an open architecture
decision, so the credit ledger is recorded but no cash is moved.

## Build

- [x] **Schema.** `20261128160000_promos_referrals.sql`: `promo_codes`, `promo_redemptions`,
      `referral_credits`, `profiles.referral_code`, RLS (public read of dashboard codes, desk read-all,
      `manage_catalogue` writes) and the seeded `WELCOME20` / `CLEAN10` codes.
- [x] **Referral functions.** `20261128170000_promos_referrals_api.sql`: `referral_assign_code`,
      `referral_claim`, `referral_settle_first` and the first-completed-booking settlement trigger.
- [x] **Promo functions.** `20261128180000_promos_referrals_api.sql`: `promo_apply`,
      `referral_credits_available`, `referral_redeem`.
- [x] **Corrective migration.** `20261128190000_promos_referrals_fixes.sql`: a shared code can now
      have one invite row per friend (`unique (referrer_id, invitee_id)`), the credit upsert has its
      matching unique index, new profiles get a code at insert, `referral_claim` resolves the
      referrer's profile code, and `promo_apply` no longer references a non-existent
      `first_booking_only` column, and `bookings.promo_code` / `bookings.promo_discount` now exist so
      the applied code is stored with the booking. Hourly/quote bookings skip promo application (their
      total is 0 until the desk prices them) instead of failing.
- [x] **API routes.** `GET /promos`, `GET /promos/:code`, `POST /referrals/redeem`, `GET /referrals`
      and `GET /referrals/:code` (public name only); session-gated calls use the shared `session()`
      helper. `POST /bookings` claims a referral before insert and applies the promo after the booking
      row exists, then stores the discounted total.
- [x] **Client.** Home dashboard carousel and `/profile/promos` read live dashboard codes with the
      bundled list as fallback; `/refer` reads the live code, friends and credit ledger, and accepts a
      friend's code.
- [x] **Admin.** `pages/Promos.tsx`, `lib/queries.ts` and `App.tsx` read/write `promo_codes` directly,
      including the dashboard-carousel toggle; `database.types.ts` regenerated from the local schema.

## Verification

- [x] `cd backend && npm test` — **19/19** pass, including four new cases: dashboard promo
      eligibility (20% of UGX 100,000 = 20,000, wrong service refused, unknown code refused); referral
      issue/self-redeem/friend-redeem/duplicate redemption with masked friend data; a desk-created
      10% carpet-clean promo redeeming at booking (UGX 85,000 → 76,500, one redemption row); and an
      hourly request holding `WELCOME20` until its UGX 100,000 quote is accepted (→ 80,000).
- [x] `cd admin-web && npx playwright test -g "creates a promo"` — 1/1 pass: creates a promo,
      toggles it off and on the App carousel, and deletes the probe row.
- [x] `cd client-app && npx tsc --noEmit` — clean.
- [x] `cd admin-web && npx tsc --noEmit` and `npm run build` — clean (pre-existing >500 kB chunk warning).
- [x] Local stack: migrations applied with `psql -f`; `supabase functions serve api` restarted and
      `GET /health` returns 200.
- [x] Booking review validates the code through `GET /promos/:code` and shows the server discount;
      confirmation uses the create response's `priceBreakdown.promoDiscount`, and quote bookings show
      the saved code until the desk prices the job. The bundled rate card is only a fallback while the
      API lookup is pending or unavailable.

## Still open
- [ ] D11: decide whether referral credits become wallet credit or a cash payout, and whether promos
      can stack with referral rewards.
- [ ] Client device/browser pass of the dashboard carousel, promo page and referral screen
      (typecheck only so far); the admin Promos page has a passing Playwright check.
- [ ] `supabase/migrations` ledger was not used (`migration up` is unsafe here); applied files are
      recorded in the progress documents.
