# DPO Payments Integration — Progress

Tracks implementation of `payments (1).md` (DPO Pay by Network).

Last updated: 2026-12-16.

## Status

Overall: ~65% (backend adapter + routes + client guard + unit tests done; committed and pushed to main; deployed api function to remote Supabase; local Supabase stack running; sandbox test attempted but DPO token rejected with "Wrong CompanyToken" — owner must get valid sandbox credentials from DPO/Network International).

## Completed

- [x] Created `backend/supabase/functions/api/dpo.ts` with:
  - `loadDpoConfig()` — reads all DPO settings from `Deno.env`, validates URLs and cross-checks sandbox/live.
  - XML transport: `xmlEscape`, `xmlElement`, `parseXml`, `parseXmlFull`, `dpoPost`.
  - Request builders: `createToken`, `verifyToken`, `GetMobilePaymentOptions`, `ChargeTokenMobile`.
  - `mapDpoResultCode()` — maps DPO result codes to paid/failed/pending.
  - `createDpoGateway()` — implements the `PaymentGateway` interface.
- [x] Registered `case 'dpo'` in `getPaymentGateway()` in `payment-gateway.ts`.
- [x] Added DPO callback routes in `index.ts`:
  - `POST /payments/dpo/push` — unsigned XML push callback, verifies via `refreshFromGateway`.
  - `GET /payments/dpo/return/:intent` — browser return, verifies and redirects to app.
  - `GET /payments/dpo/back/:intent` — back URL handler.
- [x] Updated client payment screen (`client-app/src/app/payment/[id].tsx`):
  - DPO mobile money without redirect URL now shows a pending state with instructions instead of the demo timer.
  - Polls for status via existing `awaitBookingPaymentIntent`.
  - API failure no longer falls back to demo approval.
- [x] Added `instructions` field to `PaymentIntentState` type.
- [x] Added unit tests in `backend/supabase/functions/api/dpo_test.ts` (7 tests, all passing).
- [x] Deno typecheck passes for dpo.ts and payment-gateway.ts.
- [x] Client TypeScript typecheck passes.

## Blocked / Pending

- [~] Sandbox test attempted on 2026-12-16.
  - Public DPO docs token (`...C417`, service `85325`) on `https://secure.3gdirectpay.com/API/v6/`: `802 Wrong CompanyToken`.
  - Owner-provided token (`...B040`, services `54841` and `85325`) on same URL: `802 Wrong CompanyToken` for both service IDs.
  - v7 endpoint returned `803 No request or error in Request type name` (different request format), so v6 endpoint is reachable.
  - Conclusion: the credentials are not accepted by this DPO endpoint. Owner must confirm with DPO that the token is active for API v6 sandbox and that the endpoint is correct.
- [x] Local Supabase stack started successfully on 2026-12-16.
- [ ] Owner must supply DPO sandbox credentials (Company Token, Service Service ID).
- [ ] DPO must confirm sandbox API base URL and hosted checkout URL.
- [ ] DPO must confirm MTN/Airtel MNO values and test MSISDNs.
- [ ] DPO must confirm callback registration and push notification setup.
- [ ] End-to-end sandbox verification (Visa hosted checkout, MTN/Airtel mobile money).
- [ ] Callback and reconciliation flow verification.

## Next Steps

1. Owner provides DPO sandbox credentials.
2. Set env vars and run adapter against sandbox.
3. Test Visa hosted checkout in sandbox.
4. Test MTN/Airtel mobile money in sandbox.
5. Verify callback and reconciliation flows.
6. Update progress document.
