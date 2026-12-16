# Gabfix Payments Integration — DPO Pay by Network

**Status:** Implementation specification — sandbox first  
**Market:** Uganda (`UG`)  
**Currency:** UGX  
**Payment methods:** MTN Mobile Money, Airtel Money and Visa  
**Provider:** DPO Pay by Network (legacy API branding: 3G Direct Pay)  
**API version:** v6 initially, unless DPO provisions a different version for the merchant account

This document is the implementation contract for adding DPO to Gabfix. The coding agent must follow the existing payment architecture, keep all merchant-specific values in backend environment variables, and ask the project owner for missing credentials or merchant decisions as they become necessary. Do not invent credentials, MNO codes, test phone numbers, live endpoints, or merchant settings.

---

## 1. Goals and non-negotiable requirements

1. Build and test against DPO's sandbox/UAT configuration first. No real funds should move during this phase.
2. A sandbox-to-live cutover must be configuration-only: change environment variables/secrets and deploy. Do not require source-code edits for the environment switch.
3. All DPO configuration, credentials, endpoints, callback URLs, service IDs, method toggles, MNO identifiers, transaction limits and timeouts must be environment-driven.
4. DPO credentials must exist only in the Supabase Edge Function environment. Never place them in `client-app`, `erp-app`, `admin-web`, `EXPO_PUBLIC_*`, source files, test fixtures, or logs.
5. The app must offer only the configured methods: `mtn_momo`, `airtel_money`, and `visa_card`.
6. DPO is the payment processor of record. The app must not collect, transmit, or store raw Visa PAN, expiry or CVV data.
7. A browser return, mobile prompt, or DPO push notification is not by itself proof of payment. Confirm the transaction server-to-server with DPO `verifyToken` before settling the Gabfix ledger.
8. Reuse Gabfix payment intents and the existing settlement RPC. Do not create a parallel payment ledger or a second payment-intent system.
9. Keep `fake` available for automated tests and local UI development. Never silently fall back to `fake` if DPO is misconfigured or unavailable.

## 2. What is already in the Gabfix repository

The repository contains four applications backed by one Supabase project:

| Area | Location | Payment integration responsibility |
|---|---|---|
| Customer mobile app | `client-app/` | Select a payment method, start an intent, open hosted checkout or show mobile-money instructions, poll for final status |
| Staff app | `erp-app/` | Staff-facing payment and booking views; should continue reading the same backend ledger |
| Operations console | `admin-web/` | Payment visibility and reconciliation; should continue using the existing payment records |
| Backend | `backend/` | DPO API calls, credentials, callbacks, verification and settlement |

### Existing payment code to extend

| File | Existing responsibility | DPO work |
|---|---|---|
| `backend/supabase/functions/api/payment-gateway.ts` | `PaymentGateway` interface, `fake` and `pesapal` adapters, provider selection through `PAYMENT_PROVIDER` | Add `createDpoGateway()`, DPO XML request/response handling, `fetchStatus()` via `verifyToken`, and a `dpo` provider case |
| `backend/supabase/functions/api/index.ts` | Hono API, payment-intent creation and polling, gateway event application, settlement, Pesapal callback routes | Add DPO browser-return and `pushPayments` callback routes; verify all DPO notifications before applying a gateway event |
| `backend/supabase/migrations/20261128150000_payment_intents.sql` | `payment_intents`, `payment_intent_settle()` and `payment_intent_fail()` | Reuse these. Add a migration only if implementation proves an additional persisted field is required |
| `backend/supabase/migrations/20261204090000_pesapal_gateway.sql` | Adds `checkout_url` and `payment_gateway_ipn` for Pesapal | `checkout_url` can also store DPO's Visa hosted-checkout URL. Do not add a second checkout URL column |
| `client-app/src/lib/api/bookings.ts` | `startBookingPaymentIntent()` and `awaitBookingPaymentIntent()` | Preserve the existing API contract and idempotency behaviour; allow enough time for mobile-money approval |
| `client-app/src/app/payment/[id].tsx` | Starts an intent, opens hosted checkout, polls and displays payment status | Add a real DPO mobile-prompt/instructions state. Never treat “no checkout URL” as permission to run the demo approval timer |
| `client-app/src/config/payments.ts` | Payment timing/deposit rules and method types | Keep business payment rules here; provider credentials and DPO settings do not belong here |
| `backend/tests/api-contract.test.mjs` | API contract tests, currently using the fake gateway | Add DPO route and lifecycle coverage while retaining fake-provider tests |

The current `PaymentGateway` contract already supports a hosted `checkoutUrl`, customer-facing `instructions`, and optional `fetchStatus()`. DPO can use that structure, but the client screen must be updated because DPO mobile-money payments can return instructions without a hosted checkout URL.

**Important current client behaviour:** `client-app/src/app/payment/[id].tsx` currently falls back to its demo prompt when an intent has no `checkoutUrl`. That behaviour must be changed for DPO. A DPO MTN/Airtel intent with no redirect URL is a real pending payment, not a demo payment.

### Existing payment lifecycle

Keep the existing lifecycle:

1. Client calls `POST /bookings/:id/payments/intents`.
2. Backend authenticates the customer, validates the amount/method and creates a `payment_intents` row.
3. The selected gateway creates the provider transaction.
4. Backend stores the provider reference and, for hosted checkout, the `checkout_url`.
5. Client opens the hosted URL or displays mobile-money instructions.
6. Client polls `GET /payments/intents/:id`; the backend may refresh the provider status.
7. Backend settles through `payment_intent_settle()` only after DPO verification.
8. Repeated callbacks/polls must not create duplicate `payments` rows.

Use the existing payment-intent `provider` value `dpo` and store DPO's `TransToken` as `provider_reference`. Use the Gabfix payment intent UUID as the DPO `CompanyRef` unless DPO confirms a different length/format requirement. This gives the callback a unique, server-owned correlation reference.

---

## 3. DPO API flow to implement

DPO's v6 API uses a single HTTP POST endpoint with XML request and response bodies. The documented request content types are:

```http
Content-Type: application/xml; charset=utf-8
Accept: application/xml
```

The endpoint must come from `DPO_API_BASE_URL`; do not hardcode it in the adapter.

### 3.1 Shared transaction creation — `createToken`

For each Gabfix payment intent:

- Send `CompanyToken` from `DPO_COMPANY_TOKEN`.
- Set `Request` to `createToken`.
- Set `PaymentAmount` to the validated integer amount in UGX.
- Set `PaymentCurrency` to `UGX`.
- Set `CompanyRef` to the Gabfix payment-intent UUID.
- Set `CompanyRefUnique` to `1` to ask DPO to reject a previously paid duplicate reference.
- Set `PTL` and `PTLtype` from environment configuration.
- Set `RedirectURL` and `BackURL` to the public DPO callback routes for this intent.
- Send one mandatory `Service` item with:
  - `ServiceType` from `DPO_SERVICE_TYPE_ID`.
  - `ServiceDescription` containing a short Gabfix service and booking reference.
  - `ServiceDate` from the booking's scheduled service date/time. If the booking has no usable service date, the coding agent must confirm the acceptable fallback with DPO before inventing one.
- Include customer name, phone and email only when available and needed by the DPO request/account configuration.
- Set `TransactionSource` from `DPO_TRANSACTION_SOURCE`.
- Include only metadata that is useful for reconciliation; do not send unnecessary personal data.

The DPO API documentation says the `Services` level is mandatory and at least one service must be supplied. It also says to send either `ServiceType` or `ServiceTypeName`; Gabfix should use the merchant-provisioned service type ID.

A successful `createToken` response includes `Result`, `ResultExplanation`, `TransToken` and `TransRef`. Require a successful creation result and a non-empty `TransToken`. Persist the token before returning any payment URL or instructions to the client.

### 3.2 Visa — hosted card checkout

For `visa_card`:

1. Create the DPO transaction with the card payment option selected as the default (`DefaultPayment=CC`).
2. Build the hosted checkout URL from `DPO_CHECKOUT_URL_TEMPLATE`, replacing `{token}` with the URL-encoded `TransToken`.
3. Return the URL as `checkoutUrl` in the existing payment-intent response.
4. The client opens the URL using the existing hosted-checkout navigation path.
5. DPO handles card entry, 3-D Secure and card processing. Gabfix must never receive card number or CVV fields.
6. On return/callback, the backend calls `verifyToken`; the return query parameters are correlation data only.

Do not hardcode a hosted-checkout path. The supplied sandbox-credentials reference documents `payv3.php?ID={paymentToken}`, while the general hosted-checkout reference documents `pay.asp?ID={TransToken}`. These references differ. Use the environment variable and ask DPO to confirm the exact checkout URL for the provisioned account and environment before testing.

### 3.3 MTN and Airtel — direct mobile-money prompt

For `mtn_momo` and `airtel_money`, use DPO's documented mobile-money API flow rather than pretending that a missing checkout URL means payment is complete:

1. Call `createToken` and retain the returned `TransToken`.
2. Call `GetMobilePaymentOptions` with the company token and transaction token.
3. Inspect the returned options and select the Uganda (`countryCode=UG`) option matching the requested network.
4. Use the exact provider/MNO and country values returned by DPO. The API documentation's Uganda example includes provider names such as `MTNmobileMoney` and `AirtelMobiquity_USSD`; treat these as examples, not guaranteed values for this merchant terminal.
5. Call `ChargeTokenMobile` with:
   - `TransactionToken`
   - `PhoneNumber` in the format DPO confirms for Uganda
   - `MNO` from the matching DPO mobile option or an owner-approved environment override
   - `MNOcountry` from the DPO option/configuration (the documentation examples use the country name `uganda`)
6. Return the DPO instructions in the payment-intent response. Display the instructions verbatim or preserve their meaning and required steps. Do not replace them with a generic “payment successful” message.
7. If `RedirectOption=1`, decode and open the returned redirect URL. Otherwise keep the app on a pending screen showing DPO's instructions and the phone number being charged.
8. Poll the intent status through the existing `GET /payments/intents/:id` endpoint until verified paid, failed, or timed out. A timeout on the client is not proof of failure; show a safe pending/retry status and allow the backend to reconcile.

DPO documents both instruction-based and STK/push-prompt mobile-money modes. Availability depends on the merchant terminal and the specific Ugandan MNO. The coding agent must verify that the DPO account actually returns both MTN and Airtel options before enabling each method in the app.

### 3.4 Verify final status — `verifyToken`

Implement DPO `verifyToken` as the source of truth for all methods.

- Send `Request=verifyToken`, `CompanyToken`, and the stored `TransactionToken` to `DPO_API_BASE_URL`.
- Use the existing stored provider reference; do not trust a client-supplied token.
- Interpret DPO result codes explicitly. At minimum:
  - `000`: transaction paid — eligible for settlement only after amount, currency and fraud checks pass.
  - `001`: authorized — do not assume it is captured/paid; confirm the merchant's configured charge flow with DPO.
  - `002`: overpaid/underpaid — do not settle automatically.
  - `900`: not paid yet — keep pending.
  - `901`: declined — fail the intent.
  - `903`: payment time limit passed — fail/expire according to the intent lifecycle.
  - `904`: cancelled — fail the intent.
  - Other pending/queued codes such as `003`, `005` or `007` must not be treated as paid.
- Require the returned transaction currency to be `UGX` and the final paid amount to equal the Gabfix intent amount. Do not settle a partial, overpaid, underpaid or currency-converted transaction automatically.
- Inspect `FraudAlert` according to a fraud policy confirmed with DPO. Do not silently accept high-risk/blacklisted fraud codes.
- Only after all checks pass call the existing `payment_intent_settle()` through `settleIntent()`.
- Preserve idempotency: if the intent is already paid, a repeated verify/callback must return the existing result and must not create a second ledger row.

DPO's documentation recommends calling `verifyToken` when the customer returns. It warns that a transaction not verified within 30 minutes after completion can trigger an alert to the provider. The backend should therefore verify on browser return and on DPO push callback, as well as during normal intent polling.

### 3.5 DPO `pushPayments` callback

DPO's `pushPayments` notification is an additional server notification after successful payments. It is XML and is not documented as a signed/HMAC webhook.

Add a public route in `backend/supabase/functions/api/index.ts`, for example:

- `POST /payments/dpo/push`

The route must:

1. Read and parse the XML body safely.
2. Extract `TransactionToken` and `TransactionRef`/`CompanyRef` where present.
3. Locate the matching `payment_intents` row where `provider='dpo'`.
4. Ignore the notification's success claim until the backend has called `verifyToken` with DPO.
5. Apply the verified event through the existing `applyGatewayEvent()` / `settleIntent()` path.
6. Return DPO's documented XML acknowledgement after successful processing:

```xml
<?xml version="1.0" encoding="utf-8"?>
<API3G>
  <Response>OK</Response>
</API3G>
```

Do not use the existing signed `/payments/webhook` route for DPO. Do not weaken that route or accept unsigned DPO payloads there. DPO's callback must have its own route and verification logic.

The merchant must configure the push-notification URL in the DPO merchant account/support channel. The URL must be publicly reachable over HTTPS. Localhost is not reachable by DPO; use a temporary HTTPS tunnel only for local callback testing.

### 3.6 Browser return and back URL

Add a DPO return route, for example `GET /payments/dpo/return`, and a back route if DPO uses the configured `BackURL`.

DPO documents that the redirect can include fields such as `TransID`, `CCDapproval`, `PnrID`, `TransactionToken` and `CompanyRef`. Treat these values as untrusted correlation input. Look up the intent and verify the stored transaction with DPO before showing success or deep-linking the customer back into Gabfix.

The return route should:

- verify the token server-to-server;
- settle only through the shared settlement path;
- return a small success/pending/failure page that sends the customer to the configured app deep link;
- never mark a payment paid based only on query parameters.

Use `APP_PAYMENT_RETURN_URL` if it is appropriate for the existing Gabfix deep-link flow, or introduce a DPO-specific return target as an environment variable. Do not expose any DPO secret in the return page.

---

## 4. Environment configuration

**All values below belong to the backend environment.** The coding agent must create/update the local backend environment template and read every value through `Deno.env.get()`. The owner will supply the credential and merchant-specific values when prompted.

Local secrets belong in:

`backend/supabase/.env.local`

That file must remain ignored by Git. For hosted Supabase, configure the same variables as Edge Function secrets. Do not put any DPO variable in `client-app/.env`, `EXPO_PUBLIC_*`, or a mobile build profile.

### 4.1 Required / core variables

```dotenv
# Provider selector. Keep fake for tests until DPO sandbox checks pass.
PAYMENT_PROVIDER=fake

# DPO environment selector. Never auto-detect production from credentials.
DPO_ENV=sandbox
DPO_API_VERSION=v6

# DPO API and hosted checkout URLs.
# Confirm both with DPO for the merchant's sandbox/UAT account.
DPO_API_BASE_URL=https://secure.3gdirectpay.com/API/v6/
DPO_CHECKOUT_URL_TEMPLATE=https://secure.3gdirectpay.com/payv3.php?ID={token}

# Merchant credentials and service mapping — owner supplies these.
DPO_COMPANY_TOKEN=
DPO_SERVICE_TYPE_ID=

# Gabfix market configuration.
DPO_COUNTRY_CODE=UG
DPO_COUNTRY_NAME=uganda
DPO_CURRENCY=UGX

# Public HTTPS callback base. Must be reachable by DPO.
DPO_PUBLIC_API_URL=
DPO_PUSH_CALLBACK_URL=
DPO_REDIRECT_URL_TEMPLATE=
DPO_BACK_URL_TEMPLATE=

# Transaction configuration.
DPO_TRANSACTION_SOURCE=Mobile
DPO_PTL=30
DPO_PTL_TYPE=minutes

# Enabled payment methods.
DPO_ENABLE_MTN=true
DPO_ENABLE_AIRTEL=true
DPO_ENABLE_VISA=true

# Mobile money MNO identifiers.
# Prefer values discovered from GetMobilePaymentOptions.
# Set these only if DPO confirms the exact terminal values.
DPO_MNO_MTN=
DPO_MNO_AIRTEL=

# Uganda mobile money amount limits from the current DPO MNO advisory.
# These are indicative and must be confirmed against the merchant terminal.
DPO_MIN_AMOUNT_UGX=500
DPO_MAX_AMOUNT_UGX=5000000

# Client polling / provider request behaviour.
DPO_POLL_INTERVAL_MS=2000
DPO_PAYMENT_TIMEOUT_MS=180000
DPO_REQUEST_TIMEOUT_MS=20000

# Fraud policy: confirm acceptable codes with DPO before production.
DPO_ACCEPTED_FRAUD_ALERT_CODES=000,001
```

Notes:

- `PAYMENT_PROVIDER` should be changed to `dpo` only after the adapter and sandbox tests are ready. `fake` remains the default for automated tests.
- `DPO_API_BASE_URL` and `DPO_CHECKOUT_URL_TEMPLATE` are deliberately variables even though the sandbox reference publishes values. The live/UAT values must be supplied or confirmed by DPO.
- `DPO_COMPANY_TOKEN` and `DPO_SERVICE_TYPE_ID` must belong to the same merchant test account.
- The supplied sandbox credentials page lists Account 1 with a Product Service ID and a Service Service ID, and Account 2 with a Product Service ID. Gabfix is selling services, so the coding agent should ask the owner/DPO to confirm the correct **Service Service ID** for Gabfix before proceeding.
- `DPO_MNO_MTN` and `DPO_MNO_AIRTEL` are optional overrides. Prefer dynamic lookup through `GetMobilePaymentOptions`, because DPO says MNO values depend on terminal configuration.
- `DPO_ACCEPTED_FRAUD_ALERT_CODES` is a policy setting, not a universal DPO default. The sample allowlist must be confirmed with DPO before live use.
- If the local callback URL is a tunnel, keep it in the local `.env.local`; use the deployed HTTPS API URL for hosted environments.

### 4.2 Environment-specific values

Keep one set of variable names and change only their values between environments:

| Variable | Sandbox | Live |
|---|---|---|
| `DPO_ENV` | `sandbox` | `live` |
| `DPO_API_BASE_URL` | DPO-confirmed sandbox/UAT API URL | DPO-issued live API URL |
| `DPO_CHECKOUT_URL_TEMPLATE` | DPO-confirmed sandbox hosted page | DPO-confirmed live hosted page |
| `DPO_COMPANY_TOKEN` | DPO test company token | DPO production company token |
| `DPO_SERVICE_TYPE_ID` | Test account's service ID | Live merchant service ID |
| `DPO_PUSH_CALLBACK_URL` | Public sandbox/tunnel callback | Production HTTPS callback |
| `DPO_REDIRECT_URL_TEMPLATE` | Public sandbox/tunnel return route | Production return route |
| `DPO_BACK_URL_TEMPLATE` | Public sandbox/tunnel back route | Production back route |

The source code must not contain `if sandbox then ... else ...` branches with credentials or hardcoded payment URLs. Read these values from the environment. A small environment validation function should reject missing values and reject obviously mismatched settings (for example, `DPO_ENV=live` with a sandbox token if DPO supplies an environment identifier).

### 4.3 Local setup

1. Create `backend/supabase/.env.local` using the variables above.
2. Keep `PAYMENT_PROVIDER=fake` until the DPO adapter has unit tests and the owner has supplied valid sandbox credentials.
3. Set the local public callback base to an HTTPS tunnel URL when testing DPO callbacks from outside the developer machine.
4. Run the API locally using the repository's documented command:

```bash
cd backend
npx supabase functions serve api --env-file supabase/.env.local
```

5. Do not commit `.env.local`. Add or preserve ignore rules for local environment files and secrets.

### 4.4 Hosted Supabase setup

After sandbox testing, configure the same variable names as Supabase Edge Function secrets and deploy the API function. The coding agent should use the repository's installed Supabase CLI workflow and should not print secret values in terminal output or commit history.

For the production cutover, change the environment variables to the live values supplied by DPO, set `DPO_ENV=live`, deploy, and run the production smoke test. No source changes should be necessary.

---

## 5. Uganda methods and business rules

### Visa

- Method key in Gabfix: `visa_card`.
- DPO payment selection: `CC`.
- Use hosted checkout only.
- Never collect or store card details in Gabfix.
- Confirm Visa is enabled on the actual merchant terminal, not merely available in DPO's general product list.

### MTN Mobile Money

- Method key in Gabfix: `mtn_momo`.
- DPO country code: `UG`.
- DPO country name in examples: `uganda`.
- Discover the merchant's exact MTN option through `GetMobilePaymentOptions`; do not assume an MNO string based solely on a documentation example.
- Use `ChargeTokenMobile` with the selected option's MNO value and customer phone number.
- Display the returned instructions and wait for `verifyToken`.

### Airtel Money

- Method key in Gabfix: `airtel_money`.
- DPO country code: `UG`.
- DPO country name in examples: `uganda`.
- Discover the merchant's exact Airtel option through `GetMobilePaymentOptions`.
- Use `ChargeTokenMobile` with the selected option's MNO value and customer phone number.
- Display the returned instructions and wait for `verifyToken`.

### Amount and phone validation

The current DPO MNO advisory lists Uganda MTN and Airtel as indicative UGX 500–5,000,000 transactions, with no decimal support. These values can change and may vary by merchant/operator account tier.

- Validate integer UGX amounts server-side.
- Make the minimum and maximum configurable through the environment.
- Confirm limits with DPO before enabling production.
- Normalize Ugandan numbers on the backend and send the format DPO requires. Do not trust client formatting alone.
- Never log full phone numbers, full XML payloads containing personal information, or merchant credentials.

---

## 6. Backend implementation tasks for the coding agent

Implement in this order.

### Task A — Configuration and validation

- Add a typed DPO configuration loader in `payment-gateway.ts` or a small adjacent module.
- Read every DPO setting from `Deno.env`.
- Validate required values at adapter construction.
- Normalize API base URLs and URL-encode token substitutions.
- Fail closed when `PAYMENT_PROVIDER=dpo` but required configuration is absent.
- Never fall back to `fake` after a DPO configuration or network error.

### Task B — XML transport and parsing

- Build XML safely, escaping all dynamic text/attribute content.
- Parse XML with a real, tested XML parser available in the Deno/Supabase Edge runtime; do not use fragile regular expressions as the sole parser.
- Check HTTP status, DPO `Result`/`Code`, `ResultExplanation`/`Explanation`, missing fields and malformed XML.
- Apply request timeouts and bounded response sizes.
- Redact company tokens, phone numbers and personal data from logs.
- Add unit tests for XML escaping, parsing, malformed responses and DPO error codes.

### Task C — DPO adapter

Add `createDpoGateway()` implementing the existing `PaymentGateway` interface:

- `name: 'dpo'`
- `supports(method)` must return true only for enabled methods.
- `createIntent(input)`:
  - create the DPO token;
  - store/return `TransToken` as provider reference;
  - for Visa, return the configured hosted checkout URL;
  - for MTN/Airtel, query mobile options, charge the token and return DPO instructions or redirect URL;
  - always start as pending unless a separately verified provider response proves payment is complete.
- `fetchStatus(providerReference)` must call `verifyToken` and map DPO's response into the shared `GatewayEvent` shape.
- `verifyEvent()` must not accept unsigned DPO callback data as a settled event. DPO callback routes must independently verify with DPO.

Add a `case 'dpo'` to `getPaymentGateway()`. Keep `fake` and `pesapal` unchanged.

### Task D — DPO callbacks and reconciliation

In `backend/supabase/functions/api/index.ts`:

- Add a DPO `pushPayments` XML callback route.
- Add the DPO browser return/back route(s).
- Correlate by stored `TransToken` and `CompanyRef`.
- Verify every candidate payment with DPO before calling `applyGatewayEvent()`.
- Use the existing `refreshFromGateway()`, `applyGatewayEvent()` and `settleIntent()` paths where possible.
- Return the DPO-required XML acknowledgement on a successfully processed push callback.
- Ensure duplicate callback delivery and repeated status polling are safe.
- Ensure a DPO outage leaves the intent pending rather than incorrectly marking it failed or paid.
- Ensure a customer cannot inspect another customer's payment intent.

Do not modify the signed generic `/payments/webhook` route to accept DPO's unsigned XML notifications.

### Task E — Client payment screen

Update `client-app/src/app/payment/[id].tsx` and the smallest necessary API types:

- Keep `mtn_momo`, `airtel_money`, and `visa_card` as the client method identifiers.
- Visa: open the DPO hosted checkout URL.
- MTN/Airtel: display DPO's returned instructions, show the selected network and masked phone number, and show a clear “waiting for approval” state.
- If DPO returns a redirect option, open the decoded redirect URL.
- Continue polling the existing payment-intent endpoint.
- Never invoke the demo approval timer when `PAYMENT_PROVIDER=dpo`.
- Do not show success until the backend reports the intent as `paid`.
- If polling times out, show “still confirming” and allow the customer to check again; do not create another charge automatically.
- Preserve the existing cancel/retry behaviour and idempotency key rules.

The client must not know or receive `DPO_COMPANY_TOKEN`, `DPO_SERVICE_TYPE_ID`, DPO API URLs, or MNO credentials/configuration secrets.

### Task F — Tests

Add tests for at least:

1. DPO adapter configuration validation.
2. `createToken` XML construction and response parsing.
3. `GetMobilePaymentOptions` selection for Uganda MTN and Airtel.
4. `ChargeTokenMobile` arguments and response instructions.
5. Visa hosted checkout URL construction.
6. `verifyToken` result-code mapping.
7. Currency mismatch and amount mismatch rejection.
8. Fraud-alert policy enforcement.
9. Unsigned callback cannot settle without a successful `verifyToken`.
10. DPO push callback duplicate delivery.
11. Browser return with forged query parameters.
12. DPO timeout/network error leaves the intent pending.
13. Existing fake and Pesapal tests still pass.
14. Existing payment-intent settlement remains idempotent.

Run the backend test suite:

```bash
cd backend
npm test
```

Also run the client typecheck/tests and relevant Expo app checks using the scripts already defined in the repository. Do not invent package scripts; inspect each `package.json` first.

---

## 7. Sandbox validation checklist

Do not set `PAYMENT_PROVIDER=dpo` for general app use until the adapter is ready. Test in a controlled sandbox build first.

### Gate 1 — DPO account and configuration

- [ ] Owner supplies the DPO sandbox Company Token.
- [ ] Owner/DPO confirms the matching Service Service ID for Gabfix.
- [ ] DPO confirms the sandbox/UAT API base URL.
- [ ] DPO confirms the hosted checkout URL format for Visa.
- [ ] DPO confirms the merchant account has Visa, MTN Uganda and Airtel Uganda enabled.
- [ ] DPO confirms the exact MNO values for `ChargeTokenMobile`.
- [ ] DPO supplies mobile-money test MSISDNs and expected success/failure behaviour.
- [ ] DPO confirms the callback registration procedure and push callback URL.
- [ ] DPO confirms transaction limits, fraud policy and any required merchant profile fields.

### Gate 2 — API smoke tests

- [ ] Create a token using a unique CompanyRef and the test service type.
- [ ] Confirm `TransToken` and `TransRef` are returned.
- [ ] Confirm UGX and the expected amount are present.
- [ ] Confirm `GetMobilePaymentOptions` returns the expected Uganda MTN and Airtel options.
- [ ] Confirm `ChargeTokenMobile` accepts each MNO and returns instructions.
- [ ] Confirm Visa hosted checkout opens using the environment-configured URL.
- [ ] Confirm `verifyToken` returns the expected status after each test.

### Gate 3 — App-to-ledger tests

- [ ] Test a Visa payment end to end from the Gabfix app.
- [ ] Test an MTN prompt end to end from the Gabfix app.
- [ ] Test an Airtel prompt end to end from the Gabfix app.
- [ ] Confirm pending status is visible while awaiting customer approval.
- [ ] Confirm the app never reports success before backend verification.
- [ ] Confirm exactly one `payments` row is written for a paid intent.
- [ ] Confirm failed/cancelled/expired attempts do not create paid ledger rows.
- [ ] Confirm duplicate callbacks and repeated polling do not duplicate settlement.
- [ ] Confirm the staff app and admin console see the same settled payment.
- [ ] Confirm a network interruption can recover by polling/reconciliation.

### DPO sandbox card details

The supplied DPO sandbox-credentials reference lists Visa test card `4012 8888 8888 1881`, any future expiry date and CVV `123`. It states that these sandbox card transactions always succeed and that decline/error scenarios are not supported by those test cards. Use only the DPO-published sandbox card details in the DPO sandbox; never use a real customer's card.

The DPO sandbox-credentials reference does not provide Ugandan MTN/Airtel test phone numbers. Do not borrow test numbers from another payment provider. Obtain DPO's test MSISDNs and expected result scenarios directly from DPO.

---

## 8. Important documentation discrepancies to resolve

The coding agent must surface these issues to the owner and record DPO's answer before production:

1. **Sandbox access:** The supplied `/reference/sandbox-test-credentials` page lists sandbox credentials and an API endpoint. A separate DPO page at `/docs/sandbox-test-credentials` says there is no public self-service sandbox and test credentials are issued manually. Confirm that the supplied test account/token is active and valid for this merchant integration.
2. **Hosted checkout path:** The sandbox credentials page documents `payv3.php?ID=...`; the general hosted checkout page documents `pay.asp?ID=...`. Keep the URL in `DPO_CHECKOUT_URL_TEMPLATE` and confirm the correct path with DPO.
3. **Mobile-money MNO names:** DPO says the MNO value must match the merchant terminal configuration and recommends using `GetMobilePaymentOptions`. Do not hardcode sample provider names without checking the live response from the test account.
4. **Sandbox mobile-money scenarios:** The public sandbox card instructions describe Visa test cards, not MTN/Airtel test MSISDNs. Ask DPO for mobile-money test instructions and confirm whether push prompts are simulated in the merchant's UAT environment.
5. **Production endpoint and credentials:** Do not assume that the sandbox token, service ID, endpoint or hosted-checkout URL can be reused for live. DPO must provide/confirm the production values.

---

## 9. Owner actions the coding agent must request as they become necessary

The owner has asked to receive implementation instructions through the coding agent. Therefore, when a step is blocked, the coding agent must pause and ask for the exact missing item in its normal interactive workflow. It must not fabricate a value or ask the owner to paste secrets into source code.

Request these items in sequence:

1. **Sandbox credentials:** DPO Company Token and the matching Service Service ID. Ask the owner to confirm which sandbox account DPO has activated.
2. **Endpoint confirmation:** Confirmation from DPO of the sandbox API base URL and hosted Visa checkout URL format.
3. **Mobile-money setup:** Confirmation that MTN Uganda and Airtel Uganda are enabled, the exact MNO values returned by `GetMobilePaymentOptions`, and test MSISDNs for both success and failure/pending scenarios.
4. **Callback setup:** The public HTTPS URL to register for `pushPayments`, and confirmation that DPO has enabled push notifications for the merchant account.
5. **Merchant policy:** Confirm payment limits, allowed fraud-alert codes, transaction expiry and any required customer fields.
6. **Go-live credentials:** Only after sandbox acceptance, request the production Company Token, production Service Type ID, production API/checkout URLs and callback registration confirmation.

When asking for credentials, tell the owner to provide them through the approved secret-management channel or local ignored `.env.local` file. Do not ask them to commit secrets or paste them into a source-controlled document.

---

## 10. Sandbox-to-live cutover procedure

The live cutover is configuration-only, provided DPO confirms the production account uses the same API contract.

1. Complete all sandbox checklist items and record the successful test evidence.
2. Obtain DPO's live Company Token and live Service Type ID.
3. Obtain/confirm the live API base URL and hosted checkout URL.
4. Register the production HTTPS `pushPayments` callback in the live merchant account.
5. Update the backend secrets:
   - `PAYMENT_PROVIDER=dpo`
   - `DPO_ENV=live`
   - `DPO_API_BASE_URL=<DPO production API URL>`
   - `DPO_CHECKOUT_URL_TEMPLATE=<DPO production checkout URL template>`
   - `DPO_COMPANY_TOKEN=<live token>`
   - `DPO_SERVICE_TYPE_ID=<live service type>`
   - production callback/redirect/back URLs
   - any live MNO overrides and approved fraud/limit settings
6. Deploy the Supabase `api` Edge Function.
7. Run a controlled low-value live payment with the owner's approval.
8. Verify the DPO transaction in the merchant portal and verify the matching Gabfix ledger entry.
9. Monitor callback failures, pending intents, amount/currency mismatches and reconciliation errors before opening payments to all customers.

No client-side DPO credentials or live/sandbox branching should be required. The client continues calling the same Gabfix API routes.

---

## 11. Definition of done

The integration is complete only when:

- [ ] DPO is selected by `PAYMENT_PROVIDER=dpo`.
- [ ] All DPO configuration is read from environment variables.
- [ ] Sandbox and live use the same code with different environment values.
- [ ] Visa hosted checkout works in sandbox.
- [ ] MTN Uganda works in sandbox.
- [ ] Airtel Uganda works in sandbox.
- [ ] Browser return and DPO push callback both trigger server-side `verifyToken`.
- [ ] No unsigned callback can directly settle a payment.
- [ ] Amount, currency and fraud checks run before settlement.
- [ ] Payment intents settle exactly once through the existing RPC.
- [ ] Client app does not fall back to its demo payment approval for DPO.
- [ ] Admin/staff/customer payment views use the existing ledger.
- [ ] Existing fake and Pesapal flows/tests remain intact.
- [ ] The owner has approved sandbox evidence and supplied live credentials before production activation.

---

## 12. DPO references

The implementation should use these DPO references as the primary source of truth. If a field or behaviour is unclear, the coding agent must inspect the relevant page and/or Postman request before implementing it.

- [Sandbox & Test Credentials](https://docs.dpopay.com/dpo-pay-by-network/reference/sandbox-test-credentials)
- [Quick Start Guide](https://docs.dpopay.com/dpo-pay-by-network/reference/quick-start-guide)
- [Plugins Overview](https://docs.dpopay.com/dpo-pay-by-network/reference/plugins-overview) — informational only; Gabfix is a custom app and should use the API rather than a CMS plugin.
- [DPO Pay API Collection — Postman](https://documenter.getpostman.com/view/43162886/2sB3WsPKGP)
- [Create Token (v6)](https://docs.dpopay.com/dpo-pay-by-network/reference/create-token)
- [Customer Checkout Redirect (Hosted Page)](https://docs.dpopay.com/dpo-pay-by-network/reference/customer-checkout-redirect-hosted-page)
- [Get Mobile Payment Options](https://docs.dpopay.com/dpo-pay-by-network/reference/get-mobile-payment-options)
- [Charge Token Mobile](https://docs.dpopay.com/dpo-pay-by-network/reference/charge-token-mobile)
- [Verify Token / Transaction Status Lookup](https://docs.dpopay.com/dpo-pay-by-network/reference/transaction-status-lookup)
- [Push Payments Callback](https://docs.dpopay.com/dpo-pay-by-network/reference/pushpayments)
- [MNO Advisory](https://docs.dpopay.com/dpo-pay-by-network/docs/mno-advisory)
- [DPO Pay Uganda](https://dpogroup.com/online-payments/uganda/)

The coding agent must preserve the distinction between DPO-documented behaviour, merchant-account settings confirmed by DPO, and Gabfix implementation decisions.
