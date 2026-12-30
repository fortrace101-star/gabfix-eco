# PawaPay Integration Progress

Date: 30 December 2026
Branch: `feat/pawapay-sandbox`
Guide: `GabFix PawaPay integration guide (sandbox first).md`

## Goal

Replace Pesapal and DPO with PawaPay as the single payment adapter behind the API's `PaymentGateway` interface. Start in sandbox. Do not move real money yet.

## Done

### Backend

- Added `backend/supabase/functions/api/pawapay.ts`.
  - Maps `mtn_momo` to `MTN_MOMO_UGA` and `airtel_money` to `AIRTEL_OAPI_UGA`.
  - Sends whole-shilling `UGX` deposits with the intent UUID as `depositId`.
  - Treats `ACCEPTED` as pending. Only `COMPLETED` pays and only `FAILED` or `NOT_FOUND` fails.
  - Turns a rejected request into a clear customer message.
  - Checks a timed-out or unknown deposit before deciding.
  - Adds refund send and refund status helpers.
- Updated `payment-gateway.ts`.
  - Removed Pesapal, DPO, `configurePaymentGateway`, and their cases.
  - Added the `pawapay` case and the optional `reason` field on `CreateIntentResult`.
- Updated `index.ts`.
  - Removed Pesapal and DPO routes and `APP_RETURN_URL`.
  - Added `POST /payments/pawapay/callback`, `POST /payments/pawapay/refund-callback`, and `POST /refunds/:id/send`.
  - Added phone to the intent request.
  - Returns the open PawaPay intent instead of opening a second prompt.
  - Saves the failure reason from the adapter.
  - Stops stale-intent expiry for PawaPay, because a later success must still settle.
  - Makes `POST /bookings/:id/payments` desk-only.
- Added migration `backend/supabase/migrations/20261230090000_pawapay.sql`.
  - One pending PawaPay intent per booking.
  - Unpaid bookings are not cancelled while any payment attempt is pending.
- Deleted `dpo.ts`, `dpo_test.ts`, and `tests/pesapal-gateway.test.mjs`.
- Updated `tests/api-contract.test.mjs`: the receipt test now uses `/payments/intents`.
- Updated `backend/.gitignore` and added `backend/supabase/.env.example`. The template has no secrets.

### Client app

- `src/lib/api/bookings.ts`: sends the chosen phone number, includes method and phone in the attempt key, and gets a fresh key when retrying a failed attempt.
- `src/app/payment/[id].tsx`: sends `phone`, simulates only the `fake` adapter, polls PawaPay, and shows the mobile money PIN prompt copy. A still-pending payment stays pending and tells the customer not to pay again.
- Hid Visa card from choices in review, wallet method sheets, profile payment filter, and tip methods. The type still keeps `visa_card` for old records.

### Admin web

- `src/content/privacy-policy.ts`: removed Visa and card wording and named PawaPay as the mobile money processor.

### Commit and deploy

- Commit `623b759` on branch `feat/pawapay-sandbox`, pushed to `origin`.
- Checked hosted `payment_intents`: no pending `pesapal` or `dpo` rows.
- Applied migration `20261230090000_pawapay.sql` to hosted project `qdnlclphbnsddnixqnkv`.
- Deployed the `api` Edge Function to hosted project `qdnlclphbnsddnixqnkv`.
- `/health` returned `200` after deploy.
- Hosted secrets set on project `qdnlclphbnsddnixqnkv`: `PAYMENT_PROVIDER=pawapay`, `PAWAPAY_BASE_URL=https://api.pawapay.io` (production). `PAWAPAY_API_TOKEN` must be the production token (set by the owner; the code reads `PAWAPAY_API_TOKEN`, not `PAWA_API_TOKEN`). No old `PESAPAL_*` or `DPO_*` secrets exist on the hosted project.
- `backend/supabase/.env.local` has the same PawaPay values. The file is in `.gitignore`, so the token is not in Git.

### Sandbox payment test (2026-12-30)

- User ran a sandbox payment test on the hosted API.
- Intent `c6500e5b-1f05-4282-b15a-836aa9eb20df` (booking `GBX-NEGY2LC5G8`, MTN MoMo, UGX 40,000, kind `balance`): provider `pawapay`, status `paid`, settled at `2026-12-30T02:51:41Z`, about 2.5 seconds after creation.
- Payment row `3bb5d1ef-a9ce-46be-abeb-4f2d2908f986` is `paid` with the same PawaPay deposit ID.
- Booking is `confirmed` with `total_price` 40,000.
- Not tested yet: failed payment, refund send and refund callback, duplicate callback, expired intent.
- User then ran all sandbox tests. One intent (`8205e2c8-df36-4428-82fa-94e4ba80607e`, booking `GBX-KXNCPNL6IR`, MTN MoMo, UGX 190,000) stayed `pending`; PawaPay reports `IN_RECONCILIATION`. It used the "stays pending" test number `0783456129`. The API returns this same open intent for new attempts on that booking, by design, so that booking cannot start a new prompt until PawaPay gives a final status.
- On 2026-12-30 the desk marked that sandbox intent `failed` directly in hosted `payment_intents` to unblock the booking. Sandbox test data only. Failure reason: "Sandbox test: pending test number never completed. Marked failed by desk to unblock the booking." Booking `GBX-KXNCPNL6IR` is still `confirmed` and has no pending `pawapay` intent, so it can open a new payment. Note: that unpaid booking now meets the 30-minute unpaid-expiry rule (`bookings_expire_unpaid()`), so a booking read can cancel it. Use a fresh booking for the next test.
- Changed `customerMessage` to `{Booking ID} [Customer name]`, cut to PawaPay's 22-character limit. Customer name falls back to `bookings.customer_name` when the profile has no name. Deployed the `api` function after the change; `/health` returned 200. (First version used parentheses; updated to square brackets and deployed again.)

## Checks

- `cd client-app && npx tsc --noEmit --pretty false` passed.
- `cd admin-web && npx tsc -b --pretty false` passed.
- `deno check` passed for `pawapay.ts` and `payment-gateway.ts`.
- `deno check` for `index.ts` still reports the same 32 errors that were already in the file before this work. No reported error names the new PawaPay code.
- Not run: backend tests, local Supabase stack, sandbox payments.
- `admin-web/tsconfig.tsbuildinfo` is still modified and should not be committed.

## Not done yet

1. ~~Get a PawaPay sandbox API token from https://dashboard.sandbox.pawapay.io/.~~ Done.
2. ~~Append the PawaPay lines from `backend/supabase/.env.example` to `backend/supabase/.env.local` and set `PAWAPAY_API_TOKEN`.~~ Done.
3. ~~Set hosted secrets (`PAYMENT_PROVIDER=pawapay`, `PAWAPAY_API_TOKEN`, `PAWAPAY_BASE_URL`) and remove any old `PESAPAL_*` and `DPO_*` secrets.~~ Done.
4. Set the callback URLs in the PawaPay dashboard. The dashboard needs all four fields (Checkouts, Deposits, Payouts, Refunds). Put the Deposits URL in Checkouts and Payouts too:
   - Deposits, Checkouts, Payouts: `https://qdnlclphbnsddnixqnkv.supabase.co/functions/v1/api/payments/pawapay/callback`
   - Refunds: `https://qdnlclphbnsddnixqnkv.supabase.co/functions/v1/api/payments/pawapay/refund-callback`
5. Sandbox deposit test passed (see above). Still to test: failed payment, refund send and refund callback, duplicate callback, expired intent.
6. Decide later: production token and URL, scheduled recheck of pending payments and refunds, signed requests.

## Open notes

- Tips and late-fee payments are still simulated. This work does not send them to a gateway.
- No admin refund button exists yet. Use `POST /refunds/:id/send` until one is added.
- Keep values numeric in the database and API. Format `UGX` only in the UI.
- Do not commit `.env*` files. The `.env.example` file is safe and allowed by `.gitignore`.
