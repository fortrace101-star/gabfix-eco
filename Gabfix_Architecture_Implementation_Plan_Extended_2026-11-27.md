# Gabfix Ecosystem — Architecture Implementation Plan

> **Edit required: Enhance.** Keep this plan as the governing delivery document and add an explicit edit classification to every section so implementation teams know whether to retain and extend, change, introduce or remove content.


**Prepared:** 24 November 2026  
**Repository reviewed:** `gabfix-eco-main` (uploaded ZIP; 530 archive entries)  
**Architecture baseline:** `Full_App_Architecture_2.md` (separately uploaded current version)  
**Implementation status baseline:** repository progress and readiness documents dated 24 November 2026  
**Purpose:** turn the agreed architecture into an executable, screen-level and service-level delivery plan, while recording what is already present in the repository so existing work is retained rather than rebuilt.

> Method and register of record: `Master_Watcher_Plan.md`.

---


> **Edit classification key — apply this note to every section:** **Delete** = remove the existing section/feature completely; **Enhance** = add to or extend what is already there; **Optimize** = change, refactor or modify an existing implementation; **Create** = introduce a new feature, workflow, component or section. Each section below has one primary classification and a short instruction describing the edit needed to enforce the plan. A classification applies to the work described in that section, not automatically to the whole application or repository.

## 1. Executive summary

> **Edit required: Enhance.** Retain the architecture summary and strengthen it with the implementation direction and the edit classifications used throughout this plan.


Gabfix is a multi-application cleaning and home-services platform backed by one Supabase project:

1. **Client app** — Expo / React Native customer application.
2. **ERP app (Gabfix Portal)** — Expo / React Native staff application with role-specific workspaces.
3. **Admin web** — browser application for admin, manager and customer-relations desk work.
4. **Backend** — Supabase Postgres, Auth, Storage, Realtime and Edge Functions, with one Hono `api` entry point for the client app.

The architecture document is the source of truth for behaviour and decisions. Existing client layouts and flows should be retained and connected to server data; existing legacy ERP behaviour should be adapted into the new Admin Web and ERP apps. The implementation should not introduce a shared application package or bypass the specified data-access boundaries.

### Current implementation snapshot

> **Edit required: Enhance.** Keep the verified baseline and update it as repository changes are completed; do not replace existing progress with estimates.


| Area | Current state found in the uploaded repository | Planning implication |
|---|---|---|
| Client app | All 40 page builds exist; Phase 1 is closed at code level; mock API, style gate and responsive gallery exist. Client progress reports 68.9% weighted overall, 15 Jest suites / 112 tests, and no real-device page verification. | Preserve the existing screens and finish device acceptance and backend cutover rather than rebuilding UI. |
| ERP app | Foundation and technician workflow exist: auth, role/capability gates, home, jobs, job detail, schedule, cash, notifications and profile. Setup checklist reports 13/19 ERP items complete; native/device verification remains open. | Extend the current shell into the remaining role workspaces and verify on real devices. |
| Admin web | React 19 + Vite SPA exists, with Supabase auth and live operational reads already wired for core entities. Current ecosystem progress estimates about 3/7 checklist areas complete (~43%). | Keep Vite (already in use); finish the real-data pages, forms and desk workflows. |
| Backend | Local Supabase migrations, seed data, RLS, RPCs and Hono API are present. Ecosystem progress estimates about 84% of M2 scope; the booking media contract is complete locally, while auth, payment, wallet, security, referral, review and push routes remain. | Stabilise the local schema/API contract, complete missing routes and test all security boundaries. |
| Architecture decisions | Current architecture document says 20/25 decisions are confirmed (80%). D18, D19, D21, D22 and D23 remain open. | Resolve these decisions before implementing dependent flows. |

**Important status distinction:** percentages above are area-specific measures from the project’s own progress files. They are not a single ecosystem completion percentage and must not be added together. “Implemented in code”, “verified in a browser”, “verified against local Supabase” and “verified on a physical device” are separate states.

---

## 2. Architecture rules that govern implementation

> **Edit required: Optimize.** Tighten implementation to the agreed boundaries and security rules; remove any code that violates them, without removing this governing section.


These are delivery constraints, not optional design preferences.

### 2.1 Application boundaries

> **Edit required: Optimize.** Modify app integrations and data access where they breach the defined boundaries; preserve the four independent applications.


- `client-app/`, `erp-app/`, `admin-web/` and `backend/` remain independent folders with independent package files.
- Do not introduce a monorepo workspace, shared package or Metro configuration workaround.
- The apps share the backend, not source code. Generate database types independently into each app when the schema changes.
- The client app talks to the backend only through the Hono `api` Edge Function. Do not add the Supabase client to the customer app.
- Admin Web and ERP may use the Supabase JS client for ordinary reads, live updates and permitted CRUD under RLS.
- Sensitive or rule-bearing writes must go through the designated RPC/Edge Function/Hono route. Examples include booking-stage transitions, quote decisions, assignment, cash corrections and payment confirmation.
- Every table must have RLS enabled in the same migration that creates it. Do not rely on front-end filtering for security.
- Migrations are the only route for schema changes. Do not make production-only dashboard edits.
- Use additive migrations and preserve financial/audit history. Do not hard-delete services, bookings, payments or other business records where the architecture calls for deactivation or append-only correction.

### 2.2 Technology baseline

> **Edit required: Optimize.** Align existing dependencies and services with the agreed stack; replace only conflicting technology, not working approved foundations.


| Layer | Agreed technology / direction |
|---|---|
| Customer and staff mobile | Expo + React Native + TypeScript + Expo Router |
| Admin Web | React + Vite is already present; retain it. |
| Data | Supabase Postgres; SQL migrations; RLS |
| Client API | One Hono function named `api`, on Deno |
| Other backend functions | Separate Edge Functions for distinct triggers such as webhooks, scheduled work and database-triggered notifications |
| Authentication | Supabase Auth; password sign-in at launch; staff invite codes |
| Storage | Supabase Storage; private job/inspection media and public catalogue images |
| Live updates | Supabase Realtime |
| Mobile push | Expo push service and `expo-notifications`; Firebase only supplies Android FCM credentials |
| Offline | Zustand/AsyncStorage action queue; TanStack Query persistence; NetInfo |
| Local environment | Docker Desktop, Node and Supabase CLI |
| Deployment | Manual Supabase CLI first; CI automation after a staging environment exists |
| Payment gateway | Owner to select later; fake adapter remains until a provider is selected |
| SMS provider | Owner to select later; Africa’s Talking is ruled out on cost; adapter boundary must remain provider-neutral |

### 2.3 Decisions and open questions

> **Edit required: Enhance.** Add decision owners, due dates and recorded outcomes; keep unresolved items visible until formally confirmed.


The current architecture document, updated 27 November 2026, records **25 of 25 counted decisions confirmed (100%)**. D26 (cross-app live updates and pushes) is an additional confirmed owner instruction and is not part of the 25-decision count. The implementation plan must follow the current decisions rather than the older 24 November status snapshot.

**Decided:** D18 laundry is walk-in only; D19 imports legacy customers only; D21 defines customer and staff live tracking; D22 confirms React + Vite and role-based Admin Web; D23 confirms whole-working-day staff GPS trails; D24 removes store/stock/inventory and adds job costs; D25 enforces 07-only phone numbers. D26 confirms live booking updates and recipient-specific push behaviour across all apps.

**Still open within decided areas (do not treat as blockers to unrelated work):** payment gateway and SMS provider selection; gateway-fee bearer and card availability; precise phone-number detection in technician chat; travel-time and technician-hours details; Supabase connection-limit validation; exact Admin Web page-by-page visibility; Web Push on iOS (Home Screen install or Android/desktop only); and the explicitly proposed D19 import field/duplicate/invalid-phone rules. Keep proposals visibly labelled until the owner confirms them. **Decided 2026-12-15/16 (owner answers, §15.13):** administrators keep every progress step and managers get every progress step too; quiet hours apply to manager, admin and customer relations for booking events, while customer and technician booking pushes always deliver; customer push on technician assignment stays as today; no extra staff pushes caused by customer actions; job costs and commission amounts are admin-only; one laundry shop; sales stages Lead → Contacted → Proposal → Won/Lost with the commission entry created at Won (3% of the linked booking total, else the proposal amount); support tickets go to customer relations at once with no on-shift check.

---

## 3. Design system — use the Client App theme

> **Edit required: Enhance.** Extend the existing Client App design system consistently into ERP and Admin Web, adapting layouts to each platform rather than redesigning the brand.


The client app’s `src/theme/tokens.ts` is the canonical visual reference for the client app and Admin Web. D22 confirms that Admin Web keeps the client theme. The owner has separately instructed that the ERP app use a slightly adjusted palette so it does not look identical to the client app; the precise ERP palette remains a design detail to implement and document. Do not apply the client palette unchanged to Admin Web as a new redesign, and do not move Admin Web to the ERP palette.

### 3.1 Brand palette

> **Edit required: Enhance.** Apply the existing semantic tokens across all applications and add missing state tokens only where required.


| Token | Value | Usage |
|---|---|---|
| `green50` | `#E8F6EE` | Soft selected/positive surfaces |
| `green100` | `#C5E8D3` | Light green borders and fills |
| `green300` | `#5BBF86` | Secondary green accent |
| `green500` | `#118E45` | Primary brand green, primary actions |
| `green700` | `#1A5E2F` | Deep brand green, emphasis |
| `green900` | `#1C411E` | Deepest brand green, dark text on yellow |
| `yellow50` | `#FFFCE0` | Soft highlight background |
| `yellow200` | `#F5EE5E` | Secondary highlight |
| `yellow500` | `#F7EB15` | Signature bright yellow; selected nav/accent |
| `yellow600` | `#E7BE1F` | Deeper yellow accent |
| `yellow800` | `#8A6D00` | Dark yellow text/accent |
| `bg` | `#F6F8F6` | App/page background |
| `surface` | `#FFFFFF` | Cards, sheets, fields |
| `border` | `#DDE5DF` | Dividers and field outlines |
| `text` | `#16221A` | Primary text |
| `textMuted` | `#5F6F65` | Secondary text |
| `placeholder` | `#9AA79F` | Placeholder/disabled text |
| `error` | `#D32F2F` | Destructive/error state |
| `warning` | `#E7A500` | Warning state |
| `info` | `#1976D2` | Informational state |

Use semantic tokens for success, warning, error and information states. MTN, Airtel and Visa brand colours are reserved for payment-method identity, not general interface decoration.

### 3.2 Typography

> **Edit required: Enhance.** Apply the existing Poppins and Inter hierarchy consistently; replace inconsistent local font choices where found.


- **Headings:** Poppins. Use Poppins Bold for display/H1 and Poppins SemiBold for H2/H3.
- **Body and controls:** Inter. Use Regular for body, Medium for labels/captions and SemiBold for buttons.
- **Display:** 32/40.
- **H1:** 26/34.
- **H2:** 20/28.
- **H3:** 17/24.
- **Body large:** 16/24.
- **Body:** 14/20.
- **Caption:** 12/16.
- **Button:** 16/20.
- **Price:** 20/24, tabular numerals.

Avoid introducing a new font family in one of the staff applications. The ERP already has the client token/font foundation; Admin Web has already mirrored the client typography and palette in CSS variables.

### 3.3 Geometry and spacing

> **Edit required: Optimize.** Normalize inconsistent spacing, radii, sizing and touch targets to the documented token scale.


- Spacing follows a **4-point scale**: 4, 8, 12, 16, 20, 24, 32, 40, 48 and 64.
- Radii: input 12, button 14, tile 16, card 20, sheet 28, hero 40, pill 999.
- Mobile button height: 52; compact button 40; input 52; touch target minimum 48; tab bar 64.
- Mobile header baseline: 56.
- Use white cards over `#F6F8F6`, thin neutral borders, soft green-tinted shadows and consistent 16–24 px content spacing.
- Keep sticky headers, bottom sheets, toast and modal layers in a consistent z-order.
- Avoid hard-coded colour, radius and spacing values in screen files. Use tokens.

### 3.4 Shared component patterns

> **Edit required: Enhance.** Extend the established component patterns across apps, adding missing states and variants while preserving platform-appropriate implementations.


Implement or retain these patterns consistently:

1. **Screen shell:** safe-area-aware page, background token, scrollable content and standard horizontal padding.
2. **Page heading:** Poppins title, concise supporting text, optional action on the right.
3. **Card:** white surface, 20 px radius, 16 px padding, subtle green-tinted shadow.
4. **Primary button:** green fill, white Inter SemiBold label, 52 px mobile height, 14 px radius.
5. **Secondary button:** white fill, 1.5 px green border and green label.
6. **Destructive action:** red text/fill, always separated from routine actions and confirmed where irreversible.
7. **Form field:** white surface, 52 px height, 12 px radius, 1.5 px border; clear focus and error states.
8. **Selection tile/chip:** neutral border at rest, pale green fill and green border when selected.
9. **Bottom sheet:** shared shell, pinned header/close affordance, safe-area inset and scrollable body.
10. **Status chip:** semantic tint and concise label; never use colour alone to convey status.
11. **Empty state:** small illustration/icon, direct heading, one sentence and one useful action.
12. **Loading state:** skeletons matching the final content geometry; avoid full-screen spinners for ordinary list refresh.
13. **Offline banner:** visible but compact; state whether changes are queued or whether the user must retry.
14. **Confirmation dialog:** explain the consequence in plain language and distinguish cancel from confirm.

### 3.5 Platform-specific expression

> **Edit required: Optimize.** Adjust responsive layouts and interaction patterns for mobile versus desktop while keeping the same visual language.


**Client mobile**
- Preserve the client’s existing screen layouts and booking flow.
- Use photo-led service discovery, clear category hierarchy and strong price/quote distinctions.
- Keep the bottom navigation and booking summary patterns already defined by the client UI specifications.
- Use the existing shared sheets, form engine and input components rather than creating parallel implementations.

**ERP mobile**
- Use the same brand colours and typography, but optimise density for field work: readable job cards, large status actions, obvious offline state and high-contrast information.
- Retain the established 65 px flush bottom tab bar where the current ERP shell uses it; do not arbitrarily change the measured parity baseline.
- Technician actions must be reachable with one hand and remain usable in poor connectivity.
- Do not expose customer or technician phone numbers beyond the fields explicitly allowed by the architecture.

**Admin Web**
- Use the client app's palette and fonts, with desktop-appropriate density (D22 confirmed).
- Sidebar navigation, top bar, page title, filter/action row, data table/list and detail drawer/page should form a predictable page frame.
- Use compact tables for high-volume operational data, but preserve readable row height and clear status chips.
- Provide keyboard focus rings, accessible labels, responsive layouts and clear empty/error/loading states.

---

## 4. Existing implementation inventory — record of progress

> **Edit required: Enhance.** Keep this as the evidence-based progress record; add newly verified work and update gaps without discarding existing implementation.


This section is the baseline ledger. Items below were found in the uploaded repository or stated in its dated progress/readiness documents. They are **existing work**, not new tasks. The delivery team should update their status only when new evidence is available.

### 4.1 Client app (`client-app/`)

> **Edit required: Enhance.** Retain the existing 40 page builds and current flows; connect remaining mock data and unfinished interactions to the agreed backend contracts, then complete device verification.


**Existing structure and foundations**
- Expo / React Native application with Expo Router and TypeScript.
- Theme tokens, shared styles and component styling in `src/theme/`.
- Authentication, onboarding, welcome, login, sign-up, OTP placeholder, password reset and session/device-related screens.
- Service/category configuration, service content, pricing, add-ons, media, promotions, reviews, support and payment configuration.
- Stores for booking drafts, bookings, addresses, payment methods, notifications, messages, tickets, plans, referrals, reviews, profile settings, sessions and media uploads.
- API client and REST contract already exist; the customer app is intended to remain API-only through Hono.
- Local mock API server exists under `client-app/mock/`.
- Style-check script exists at `client-app/scripts/check-style.mjs`.
- Existing service form engine and dynamic form renderers exist, with seed schemas and tests.
- Shared bottom-sheet and booking-flow components have been consolidated.

**Existing user-facing flows and capabilities**
- Home dashboard and service discovery/category pages.
- Search and service detail.
- Booking flow, address/location, dynamic service scope questions, review/confirmation.
- Quote request flow and quote-related client screens.
- Booking list/detail, rescheduling/cancellation-related flows and receipts.
- Payments, mobile-money number handling, balance payment, wallet/payment methods and review/tip flow.
- Reviews and rating prompts.
- Support/help centre, tickets and chat client-side stores/screens.
- Notifications, preferences and quiet-hours surfaces.
- Referral and recurring-plan client surfaces.
- Profile, security, device/session and account-management surfaces.
- Live-tracking client hooks and tracking-related UI contracts.
- Offline/local draft persistence and retry-oriented client mechanisms where already specified.

**Recorded verification**
- The client progress record reports all 40 page builds exist and screen-build work is closed.
- Phase 1 close (24 Nov) reports TypeScript, lint, Jest (15 suites / 112 tests) and style gate passing.
- Mock API smoke checks cover health, search, booking, idempotent replay, tracking and an OTP error case.
- Responsive `/dev` gallery was captured at 360×800, 390×844 and 430×932 with no horizontal overflow.
- No real-device verification is recorded for the 40 pages. Do not label these pages device-accepted until the device checklist is completed.

**Remaining client work**
- Complete physical-device acceptance for the client journeys, including Android and iOS where available.
- Complete Hono backend contract coverage and cut over the remaining mock-backed stores.
- Confirm server-driven catalogue/forms/pricing data matches existing client layouts.
- Finish live tracking once D21 is decided.
- Verify push on development builds with real credentials.
- Confirm account deletion, guest receipts/feedback and recurring-plan behaviour against the server.
- Verify upload, retry, duplicate prevention and offline recovery on real devices.

### 4.2 ERP app (`erp-app/`)

> **Edit required: Enhance.** Build on the existing app shell, role gates, technician flow, cash and offline queue; add missing role workspaces and complete native/device verification.


**Existing code found**
- Independent Expo / React Native app, named Gabfix Portal.
- Theme token files copied from the client visual system.
- App configuration, app identity, logo/icon and splash assets.
- Supabase client/environment handling and generated database types.
- Authentication store and sign-in screen.
- Capability/role gate (`RequireCapability`) and role/capability utilities.
- Main app shell and role-aware tab navigation.
- Screens/routes present for Home, Jobs list, Job detail, Schedule, Cash, Notifications and Profile.
- Job photo component and photo/storage helpers.
- Offline banner, ordered action queue, sync manager and query-cache persistence.
- Status rules, formatting, phone helpers and generated database types.

**Recorded implemented behaviour**
- Staff sign-in against local Supabase was browser-verified for technician, desk and manager demo users.
- Role-filtered navigation and RLS-scoped job data were verified in the browser export.
- Technician job status flow exists: On the way → Start/In Progress → Complete.
- Job detail displays customer, contact and address data permitted to the assigned technician.
- Cash payment recording and cash/handover surfaces exist.
- Offline action queue replays status/cash actions when connectivity returns; a “Waiting to sync” list is present in Profile.
- Home dashboard, schedule and job list have browser-level implementation.
- Visual shell has been measured against client app dimensions: Poppins page title, header/avatar/bell placement and a flush 65 px bottom bar.
- ERP release checklist records the baseline app identity, icon and splash setup.

**Recorded gaps**
- No physical-device/native acceptance pass is recorded.
- Camera and gallery capture have not been verified on a real device.
- Push notifications remain open.
- Inspection capture/report flow remains open.
- Sales operator screens remain open.
- Laundry operator workspace and machine workflow remain to be completed/verified.
- Manager and admin ERP role-specific views need the full agreed role home-screen content.
- Confirm offline queue conflict/reassignment behaviour under real network loss and restore.

### 4.3 Admin Web (`admin-web/`)

> **Edit required: Enhance.** Keep the React/Vite foundation, live operational reads and existing pages; complete real-data conversion and missing desk workflows.


**Existing code found**
- React 19 + Vite SPA, TypeScript.
- Existing App shell, Sidebar, Topbar, Login, UI primitives, icon and chart components.
- Pages present: Overview, Bookings, Cash, Cleaners, Customers, Payments, Promos, Reports, Services and Settings.
- Supabase client, auth helpers, database types, query helpers, phone helper and formatting utilities.
- CSS theme variables and client-app typography/palette alignment.
- Existing technician assignment dialog and operational components.

**Recorded implementation**
- Supabase Auth and role mapping exist.
- Live queries are recorded for bookings, booking items, assignments, addresses, profiles, technicians, payments, cash handovers and cash disputes.
- Overview page has a gradient hero, greeting and four stat tiles.
- Sidebar selected state uses the client brand yellow.
- Typecheck and Vite production build have passed.
- Admin web is no longer accurately described as wholly mock-only: core operational reads are already connected. Some pages/settings still use mock or placeholder data.

**Remaining Admin Web work**
- Complete page-by-page real-data conversion and remove remaining mock/demo assumptions.
- Build the support queue (support conversations, tickets and technician chats).
- Implement the full service/category/form builder and version history.
- Complete booking detail, quote/inspection decision controls and manager queues.
- Complete cost entry, commission approval/payout, referral and promo administration.
- Complete reports/invoices and export flows.
- Complete audit-log viewing, settings and notification preference/template administration as agreed.
- Run accessibility, keyboard, responsive and browser acceptance passes.
- Add production deployment configuration after staging is available.

### 4.4 Backend (`backend/`)

> **Edit required: Enhance.** Preserve migrations, RLS, RPCs and existing Hono routes; complete missing contracts, integrations, tests and deployment configuration.


**Existing code found**
- Supabase config and local project structure.
- SQL migrations and seed file.
- Hono `api` Edge Function.
- Generated database types in ERP and Admin Web.
- Supabase local-first guidelines.
- Migrations for portal core, helper functions, RLS, RPCs, storage, booking contact/address access, Phase 2 core/RLS/storage and catalogue keys.

**Recorded backend progress**
- Local containers and `supabase db reset` have been run successfully according to ecosystem progress.
- RLS and audit triggers, capabilities/RPCs, private media buckets and seed data exist.
- Seed data includes demo auth users/profiles, bookings, assignments and services.
- Local REST checks verified technician-scoped access versus manager/desk-wide access.
- Booking status RPC flow and key assignment constraints were tested.
- Hono `api` has local routes for health, profile, catalogue, services, search, availability, bookings, quotes, support and notifications; idempotent booking writes have been smoke-tested.
- The project progress reports roughly 84% of M2 scope.

**Remaining backend work**
- Complete missing Hono routes for auth, payment, wallet/receipts, security/sessions, referrals, reviews, push and any remaining client store contracts (booking media targets/complete/refresh/delete are done).
- Complete payment webhook and adapter behaviour; keep fake gateway until provider selection.
- Implement and verify notification event triggers, de-duplication, quiet hours and push receipt cleanup.
- Complete scheduled jobs for reminders, plan visits, guest link expiry and housekeeping.
- Complete RLS negative tests for every role and object ownership boundary.
- Complete upload policies and signed-URL lifecycle tests.
- Re-run migrations from an empty local database and prove deterministic reset.
- Prepare separate staging and production configuration/secrets.

### 4.5 Cross-project documentation already present

> **Edit required: Optimize.** Consolidate conflicting or superseded guidance by marking the current architecture as authoritative; retain useful historical documents as references.


The repository also contains:
- `Full_App_Architecture_2.md`
- `gabfix-eco-progress.md`
- `Technician_App_Setup_Checklist.md`
- `erp-app/ERP_Release_Readiness_Checklist.md`
- `client-app/Gabfix_UI_Progress.md`
- `client-app/Gabfix_Implementation_Plan.md`
- `client-app/Gabfix_App_Ui_1.md` and `Gabfix_App_Ui_2.md`
- `client-app/Phase_2_Unified_Implementation_Checklist.md`
- `client-app/Client_App_Ecosystem_Alignment.md`
- Phase 2 stage and addendum documents

These documents remain useful implementation references. Where older UI or Phase 2 documentation conflicts with the current architecture, the architecture takes precedence.

---

## 5. Target system structure and data flow

> **Edit required: Optimize.** Align the existing implementations and integration paths to this target structure; change only the components and flows that do not conform.


### 5.1 Logical architecture

> **Edit required: Optimize.** Modify integrations to match the defined app-to-backend boundaries and preserve the single Supabase project and designated API paths.


```text
Customer
  └── Client App (Expo)
        └── Hono `api` Edge Function
              ├── Auth/session validation
              ├── Request validation and idempotency
              ├── Domain rules (pricing, forms, booking stages)
              └── Supabase Postgres / Storage

Staff
  ├── ERP App (Expo; all staff roles)
  │     ├── Supabase JS: permitted reads / realtime / CRUD under RLS
  │     └── RPCs / Edge Functions: sensitive writes
  └── Admin Web (React + Vite)
        ├── Supabase JS: permitted reads / realtime / CRUD under RLS
        └── RPCs / Edge Functions: sensitive writes

Supabase project
  ├── Postgres + migrations + RLS + audit
  ├── Auth
  ├── Storage
  ├── Realtime
  ├── Hono `api`
  ├── Separate webhook / scheduled / database-triggered functions
  └── Expo Push service integration
```

### 5.2 Core request lifecycle

> **Edit required: Enhance.** Implement and verify each validation, persistence, audit, realtime, notification and offline-retry step that is not already present.


1. The app authenticates the user and obtains a Supabase session.
2. The app sends only the data required for the requested action.
3. Hono or the relevant RPC/function validates identity, role, schema, ownership, state transition and idempotency.
4. The database enforces constraints and RLS.
5. The write and audit event are committed.
6. Realtime updates refresh connected staff screens; notification triggers create in-app notifications and send push where configured.
7. The client receives the architecture-defined response/error shape and updates local cache.
8. If offline, supported staff actions are persisted locally with a unique idempotency key and original timestamp, then replayed in order.

### 5.3 Domain modules

> **Edit required: Enhance.** Complete domain modules incrementally, reusing existing code and introducing only missing services, screens, tables and contracts.


Build and test around these bounded modules:

- Identity, staff invites, sessions and device management
- Roles, capabilities and RLS
- Service catalogue, categories, pricing and dynamic forms
- Booking requests, booking lifecycle and cancellation requests
- Quotes, optional inspections and inspection media
- Dispatch, technician availability, crew and schedule
- Job execution, task checklist, timer, before/after photos and offline sync
- Payments, balances, cash held, handovers and disputes
- Job costs, margins and sales commission
- Laundry orders, machines and laundry cash
- Support conversations, tickets and booking chat
- Notifications, preferences and quiet hours
- Promos, referrals and recurring plans
- Guest links, receipts, feedback and legal pages
- Reports, invoices and audit log

---

## 6. Detailed implementation workstreams

> **Edit required: Enhance.** Use the workstreams as the execution backlog; mark existing work complete only when supported by repository evidence and acceptance results.


The sequence below is dependency-aware. It is not a mandate to rewrite existing screens. Each task begins with a repository audit, then extends or connects the existing implementation.

### Workstream A — Repository baseline, integration and quality gates

> **Edit required: Optimize.** Standardize the existing per-app setup and quality checks; correct failing or inconsistent scripts without creating a monorepo workspace.


**Goal:** make the repository reproducible and establish a reliable acceptance baseline.

**Tasks**
1. Record the exact current commit and working-tree state for all four folders.
2. Install dependencies independently in each app; do not create a root workspace.
3. Run each app’s typecheck, lint and test commands and save outputs.
4. Run `supabase start` and `supabase db reset`; verify all migrations replay from zero.
5. Confirm generated database types match the current schema in both staff apps.
6. Verify environment variable names and `.env.example` files; ensure secrets are absent from Git.
7. Keep seed/demo users local-only; never deploy seed credentials.
8. Add a root-level project index linking architecture, progress and each app’s checklist.

**Visual/UX outputs**
- No new customer-facing screen.
- Add a developer-only system status page or documented smoke-test panel only if useful; it must not ship to production.
- Capture consistent screenshots for the baseline gallery at mobile widths and desktop breakpoints.

**Acceptance**
- Fresh local setup succeeds from documented instructions.
- Database reset is repeatable.
- All app quality commands have a recorded pass/fail state.
- No secrets or production test accounts are committed.

### Workstream B — Backend foundation and contract completion

> **Edit required: Enhance.** Extend the existing Supabase/Hono foundation with missing routes, contracts, triggers, policies and integration tests.


**Goal:** complete the server boundary before connecting all remaining app features.

**Tasks**
1. Review each existing Hono route against the client API contract.
2. Establish route groups and validation schemas; reject unknown fields.
3. Keep one Hono entry point for customer app routes; do not create parallel client APIs.
4. Centralise shared server-side form, pricing, booking-stage and push helpers in `_shared`.
5. Use idempotency keys on every retryable write.
6. Ensure rule-bearing writes are implemented through RPC/function paths, not unrestricted direct updates.
7. Complete the remaining client routes: media, payments, wallet, reviews, referrals, plans, tickets, chat, receipts and push-token lifecycle.
8. Keep webhooks, cron and database-triggered notifications as separate functions.
9. Add structured error responses and stable error codes.
10. Add integration tests for success, invalid payload, unauthorised role, wrong owner, invalid stage, duplicate retry and offline replay.

**Visual/UX outputs**
- API error messages must map to plain-language app states: session expired, no permission, unavailable, validation error, already processed, conflict and retry later.
- Admin/ERP screens must show non-blocking retry states and a clear “last updated” indicator where stale data matters.

**Acceptance**
- Every client store switched from mock to API has a documented route and test.
- Repeating a request with the same idempotency key creates no duplicate booking/payment/action.
- Hono auth and RLS both enforce the intended identity boundary.

### Workstream C — Authentication, roles and account lifecycle

> **Edit required: Enhance.** Build on existing auth and capability gates; add missing account lifecycle, invitation, recovery and device-management behaviours.


**Goal:** one account model across client, ERP and Admin Web.

**Tasks**
1. Confirm Supabase Auth customer sign-up/sign-in with phone or email and password.
2. Implement profile creation trigger and default customer role.
3. Implement staff invite creation, expiry, revocation, one-time redemption and role assignment.
4. Implement role/capability checks server-side and in route guards.
5. Implement device/session list, login history and admin device reset.
6. Implement deactivation and reactivation request flows.
7. Implement permanent customer deletion with password confirmation, safeguards, personal-data blanking and preserved financial records as defined in D14.
8. Keep staff accounts deactivation-only.
9. Apply D25 phone standard consistently: entry is 10 digits beginning `07`; legacy stored forms are normalised as a data migration/display fix; international form is created only for external provider links.

**Screens and visual details**
- **Client sign-in:** branded green gradient or approved auth treatment; Gabfix mark; clear phone/email selector or input; password field with visibility control; forgot-password link; primary green button; accessible error copy.
- **Client sign-up:** name, 07 phone, email/password as specified; concise privacy/terms links; validation inline.
- **Staff sign-in:** same typography and palette, but staff/Portal identity; invite-code registration screen; deactivated-account state.
- **Profile → Devices:** list device label/platform, last seen and current-session badge; “Sign out” action; admin reset action in staff management.
- **Delete account:** explanation screen, password confirmation, explicit irreversible warning, blocked states for upcoming bookings, unpaid balances, disputes or active plan.

**Acceptance**
- Customer cannot self-assign staff roles.
- Staff cannot sign up without a valid invite.
- Deactivated staff sessions are rejected.
- Deletion preserves financial/audit history and blanks only specified personal fields.

### Workstream D — Service catalogue, categories, pricing and dynamic forms

> **Edit required: Enhance.** Retain existing catalogue foundations and add the full configurable category, pricing, question/form and versioning workflows.


**Goal:** the database becomes the source of truth while preserving client layouts.

**Tasks**
1. Seed the existing seven customer categories and current service catalogue.
2. Implement category parent/child hierarchy, order, active state and inherited form.
3. Implement service name, description, image, category, required skill, pricing type, price/rate, duration and active state.
4. Keep customer category and technician skill separate.
5. Implement fixed, hourly and quote pricing types.
6. Implement admin-editable discounts, add-ons, materials, VAT and other values retained from the client app.
7. Implement versioned form definitions and booking form snapshots.
8. Preserve the nine existing field types and conditional visibility rules.
9. Implement form version history; old bookings must render the saved snapshot.
10. Deactivation hides a category/service from new customer bookings but preserves historical records.
11. Keep the existing client form layouts; new server-defined services reuse the same form engine.

**Admin Web screens**
- **Catalogue overview:** category tree on the left, service list/table on the right; search, active filter and Add category/service actions.
- **Category editor:** name, description, image, parent category, order, active toggle and optional inherited form.
- **Service editor:** image upload/preview, name, description, category, skill, pricing type segmented control, amount/rate, duration, active state.
- **Form builder:** section list, field palette, drag/reorder controls, field configuration, required toggle, conditional rule editor, preview and version history.
- **Service preview:** mobile-like card/form preview showing what the customer will see.

**Client screens**
- Catalogue category page with image, name and service count.
- Service card with one image, name, short description and fixed price/hourly rate/“Request a quote”.
- Service detail and booking form generated from the server form definition.
- Clear quote/inspection messaging; no customer selection of crew size.

**Acceptance**
- New services can be added without a client app release if they use existing field types/layouts.
- Old bookings render their original questions and answers after form edits.
- Fixed price is payable at booking; hourly/quote payment follows customer quote confirmation.
- Only active services/categories appear in the customer catalogue.

### Workstream E — Booking lifecycle, quotes, inspections and cancellation

> **Edit required: Enhance.** Connect and complete the booking lifecycle around existing booking APIs and screens; add missing quote, inspection, approval and cancellation states.


**Goal:** enforce the booking state machine consistently across all apps.

**Tasks**
1. Implement the agreed booking stages and a single server-side stage-transition function.
2. Persist every transition in `booking_status_history`.
3. Distinguish customer-created bookings from staff-created bookings and sales proposals.
4. Implement staff-created booking confirmation by manager phone call and record who confirmed and when.
5. Implement quote request lifecycle for hourly and quote services.
6. Implement optional inspection decision: manager/admin can quote directly or require an inspection.
7. Implement inspection scheduling, inspector assignment, checklist, notes, measurements, recommendations and media.
8. Lock submitted inspection reports; allow addenda without changing the original.
9. Implement customer quote accept/decline and move accepted requests into normal booking flow.
10. Implement cancellation request rules and manager decision queue.
11. Apply the agreed late-fee rules and ensure no staff role can bypass a restriction through a direct update.

**Client screens**
- **Bookings tabs:** Requests, Upcoming and Past; stage/status chip; concise next action.
- **Request detail:** service, address, date/time, submitted form answers, media, quote/inspection progress and customer response actions.
- **Inspection progress:** inspection required, scheduled, inspected; show scheduled date/time and a short explanation.
- **Quote review:** clear itemised total, VAT/discount lines, hours/crew context where relevant, accept/decline actions.
- **Cancellation request:** reason capture and pending/approved/declined state with decision note.

**Admin Web screens**
- **Booking queue:** filters by stage, date, source, service and assigned crew; status chip and priority indicators.
- **Booking detail:** customer, address, service, form snapshot, quote, payments, photos, status history, crew, costs and audit context.
- **Manager decision queue:** staff-created bookings to phone-confirm, cancellation requests and quote/inspection decisions.
- **Inspection workspace:** schedule inspector, view checklist, media gallery, notes, measurements and addenda.

**Acceptance**
- No invalid state transition is possible through app, API or direct client call.
- Staff-created bookings remain unconfirmed until manager confirmation.
- Quote/hourly request does not appear as an upcoming confirmed booking until accepted.
- Submitted inspection report is immutable except for addenda.

### Workstream F — Dispatch, technician work and offline operations

> **Edit required: Enhance.** Extend the existing technician job flow and offline queue with dispatch, assignment, crew, checklist, media and conflict-recovery behaviour.


**Goal:** complete field execution without compromising assignment rules or offline reliability.

**Tasks**
1. Implement technician profiles, skills, weekly availability and date overrides.
2. Implement dispatcher candidate filtering: availability, overlapping jobs, time off, work hours and daily hours cap.
3. Rank eligible candidates by skill match and priority rating; dispatcher makes the final decision.
4. Implement multi-technician crew with exactly one lead.
5. Trigger assignment notification.
6. Implement technician day/schedule views and job detail.
7. Implement required task checklist; required tasks block completion.
8. Keep job timer for overrun alerts/travel-time data; hourly billing remains the confirmed quote hours.
9. Implement before/after photos in private storage.
10. Implement ordered offline action queue with unique IDs, original timestamps, background media upload and retry.
11. Server wins on conflict if a job is reassigned while a technician is offline; show a clear resolution message.
12. Implement inspection assignment/capture and technician chat when those dependent features are ready.

**ERP technician screens**
- **Home:** greeting, today’s job count, next job card, cash owed, tips and assigned inspection; no irrelevant admin data.
- **Jobs list:** Today/Upcoming segments, job status, scheduled time, service, area and lead/helper indicator.
- **Job detail:** customer/service summary, permitted address/contact fields, dynamic form answers, task checklist, photos, timer and stage action.
- **Status actions:** large, high-contrast “On the way”, “Start job” and “Complete job” actions, shown only when valid.
- **Photo capture:** before/after segmented area, thumbnail grid, upload progress, retry state and camera/library actions.
- **Offline state:** persistent but compact banner; queue count; per-action sync status in Profile.
- **Schedule:** week/day view, working hours and assigned job cards.
- **Inspection detail:** checklist, measurements, notes and media capture when D9 workflow is enabled.

**Acceptance**
- Technician sees only assigned work and only permitted customer fields.
- Technician cannot claim or self-assign a job.
- Exactly one lead is enforced by database constraint.
- Offline actions replay once, in order, with original timestamps.
- Required checklist items block completion.

### Workstream G — Payments, balances, cash and job costs

> **Edit required: Enhance.** Retain existing cash and handover foundations; introduce missing payment-provider adapters, balance handling, cost capture and reconciliation controls.


**Goal:** financial records are auditable and derived from payment/cost entries.

**Tasks**
1. Implement multiple payment rows per booking/order.
2. Calculate total paid and balance from confirmed payment rows; never type balance manually.
3. Support app payment and cash payment, including partial payment.
4. Implement gateway adapter and fake provider; keep provider choice open until owner selects it.
5. Verify provider webhooks by signature, amount and reference; webhook processing must be idempotent.
6. Implement technician cash collection, cash handover, cash disputes and manager/admin resolution.
7. Keep laundry cash separate from contract-job cash.
8. Implement admin job-cost entry; margin is calculated as booking total less job costs.
9. Implement `costs_complete` action by admin.
10. Implement 3% sales commission of net income (price before VAT less job costs), floor at zero, payable only after job completion, payment and costs completion.
11. Implement manager monthly commission approval and admin payout screen.
12. Implement payment receipts consistently in-app, guest page and PDF.

**Client screens**
- Payment method selection (MTN, Airtel, Visa only when supported/approved; cash after service).
- Payment confirmation/pending/failed states.
- Booking payment summary: total, paid, balance and payment history.
- Receipt view and PDF/share action.
- Payment retry that does not create duplicate transactions.

**ERP screens**
- Technician Cash: cash collected, amount owed, handover history, open dispute and handover form.
- Laundry Cash: shop takings and orders, isolated from job cash.
- Admin cost entry: list of job cost lines with description and amount; calculated total; “Costs complete” action.
- Manager commission approval: monthly list with net-income calculation and approval controls.
- Admin commission payout: approved staff amounts, payout status and audit trail.

**Admin Web**
- Payments table with booking/order, customer, amount, method, status, provider reference, date and recorded-by.
- Cash page with technician totals, handovers and disputes.
- Job costs panel on booking detail.
- Commission approval and payout views.
- Reports and invoices with explicit date filters and export actions.

**Acceptance**
- Paid and balance values derive from payment rows.
- A payment record is never edited/deleted by the person who created it; correction is a new audited entry.
- Laundry cash is excluded from contract job cash/commission.
- Commission cannot be released before completion, confirmed payment and costs completion.

### Workstream H — Laundry orders and machines

> **Edit required: Create.** Introduce the laundry-specific customer/staff workflows, machine tracking and supporting data structures after the open laundry scope decision is confirmed.


**Goal:** deliver the agreed laundry operator workspace while keeping the scope free of stock/inventory.

**Tasks**
1. Implement laundry order stages: received, washing, drying, ready, delivered.
2. Support walk-in customers with name and phone only.
3. Implement machine records and machine activity logs.
4. Implement pickup/delivery information where agreed.
5. Keep shop cash and laundry payments separate from job cash.
6. Do not add inventory, stock, purchasing or tool checkout; those legacy modules were removed by D24.
7. Implement app-customer laundry flow only after D18 is resolved.

**ERP laundry operator home**
- Orders by stage with visible counts.
- Pickup and delivery queue.
- Shop cash summary and recent payments.
- Machine status and service-due indicators.
- Quick action to create walk-in order.

**Laundry order detail**
- Customer/walk-in identity, order items/notes as specified, current stage, timestamps, payment history and pickup/delivery actions.
- Stage actions should be prominent and sequential.
- Do not show inventory balances or stock deductions.

**Acceptance**
- Walk-in order can be created without an auth account.
- Stage history is traceable.
- Laundry cash is kept out of job cash and commission calculations.
- No inventory/stock module is implemented.

### Workstream I — Customer relations, support chat, tickets and technician chat

> **Edit required: Enhance.** Extend existing support foundations into complete desk queues, ticket states, customer conversations and permission-controlled technician chat.


**Goal:** one coherent support queue across Admin Web and the relevant ERP roles.

**Tasks**
1. Implement one ongoing support conversation per customer.
2. Implement ticket categories, ticket number, messages, status and up to three attachments.
3. Implement merged customer-relations queue for chats and tickets.
4. Implement booking chat between customer and current lead technician only.
5. Open technician chat on lead assignment; close and make read-only on job completion.
6. On lead change, preserve history and grant the new lead access.
7. Block phone numbers in technician chat server-side; client-side check is only an additional UX safeguard.
8. Notify the other participant on new chat messages; notify customer relations on new ticket/reply.
9. Support ticket reopen within seven days of resolution.
10. Link tickets and support messages to a booking/order where relevant.

**Client screens**
- Inbox with support conversation and booking-specific technician threads.
- Booking chat header clearly identifies the job and lead technician; no phone number is exposed.
- Closed chat state with read-only history and explanation.
- Help ticket creation, category, subject, message, attachment preview and status.
- Resolved ticket with Reopen action during the allowed window.

**Admin Web / ERP customer-relations screens**
- Unified queue sorted by latest activity.
- Tabs/filters for unread support, open tickets, in-progress tickets and resolved items.
- Conversation view with customer context and linked booking/order.
- Ticket detail with messages, attachments, status, internal note/resolution note and reopen state.
- Booking technician chat is read-only for desk staff.

**Acceptance**
- One support conversation per customer is enforced.
- Customer cannot read another customer’s conversation/tickets.
- Only current lead and customer can write to an open booking chat.
- Phone numbers are rejected by the server in technician chat.
- Closed booking chat is read-only.

### Workstream J — Notifications and communication preferences

> **Edit required: Enhance.** Build on existing notification routes and screens; add event coverage, preference controls, quiet hours, push delivery and retry/cleanup behaviour.


**Goal:** dependable, role-aware notification delivery.

**Tasks**
1. Persist every notification event in the `notifications` table.
2. Register Expo push tokens separately for each installed app/device.
3. Trigger sending through database webhook → Edge Function → Expo push service.
4. Apply preferences and quiet hours; identify critical events only after the relevant rule is confirmed.
5. Batch messages within Expo payload limits.
6. Process push tickets/receipts and remove dead device tokens.
7. Add deduplication to prevent repeated alerts for retried database events.
8. Keep channel IDs stable after release.
9. Implement Admin Web notification bell/unread count if retained in the final web design.
10. Keep notification wording fixed until editable templates are explicitly brought into a later release.

**Visual requirements**
- Bell with unread badge in Admin Web and ERP header.
- Notification list with clear title, short body, timestamp and read/unread distinction.
- Group or filter by category only if it improves scanning.
- Quiet-hours screen in the client app uses clear start/end times and a simple enable toggle.
- Permission-denied state explains how to enable notifications in device settings.

**Acceptance**
- In-app notification row is created even if push delivery fails.
- Duplicate event does not create duplicate notification.
- Dead tokens are pruned.
- Critical-event/quiet-hours behaviour matches confirmed settings.

### Workstream K — Promos, referrals and recurring plans

> **Edit required: Enhance.** Keep existing promo foundations and add missing referral attribution, eligibility, recurring-plan scheduling and administration.


**Goal:** implement growth and repeat-service features with server-enforced eligibility.

**Tasks**
1. Implement admin-managed promo codes, expiry, limits, service restrictions and one-per-customer rules.
2. Implement referral code/link, referred friend eligibility, qualifying first booking and payout state.
3. Implement recurring plans: weekly, several times per week, monthly and custom interval in days/weeks.
4. Create the next week of visits and roll the window forward over time.
5. Each visit is an ordinary booking with its own receipt and payment rows.
6. Apply repeat discount to every visit; promo and friend referral discount apply only to first visit.
7. No automatic recurring charge; remind customer to pay each visit.
8. Keep optional preferred lead technician on the plan; manager assigns them per visit where possible.
9. Notify customer beforehand if a replacement technician is assigned.
10. Skip, pause, resume and end controls must be available.
11. Block account deletion while a plan is active; customer must end it first.

**Client screens**
- Refer & Earn: referral code/link, share action, status and reward progress.
- Promo entry: code, eligibility feedback and discount summary.
- Plans list: service, schedule, next visit, preferred technician, status and repeat discount.
- Plan detail: upcoming visits, skip, pause/resume, end and change preferred technician request.
- Visit detail remains a normal booking detail with plan marker.

**Admin Web**
- Promo management table/editor.
- Referral ledger and payout status.
- Customer page Plans panel.
- Plan settings for first visit lead time, creation window and discount, where approved.
- Manager plan assignment visibility and replacement workflow.

**Acceptance**
- Discount eligibility is enforced by server.
- Visit creation is idempotent and never creates duplicates.
- No automatic payment is attempted.
- Deletion is blocked while plan is active.

### Workstream L — Guest links, receipts, feedback and legal pages

> **Edit required: Enhance.** Connect existing guest-facing or client UI surfaces to secure server-side token, receipt, feedback and legal-content behaviour; add missing screens as needed.


**Goal:** make staff-created bookings usable by customers without requiring app installation.

**Tasks**
1. Generate a private, long-random-token guest link for staff-made bookings.
2. Guest page shows readable receipt, payment status, PDF download, app download link and one-time feedback form.
3. Do not expose technician phone number or full street address; show area only.
4. Expire/hide booking details after the configured number of days (30 by default); show contact-company instruction.
5. Server generates the canonical receipt used in client app, guest page and PDF.
6. Show VAT and discounts as separate receipt lines; one receipt number per booking with all payment rows.
7. Feedback is one star rating plus optional comment per booking, routed to customer relations and separate from technician rating.
8. Publish Terms, Privacy and Payment/Refund public web pages.
9. Ensure privacy policy describes deletion and referral terms match current decision.

**Visual requirements**
- Guest receipt page: clean, mobile-first, Gabfix logo, receipt reference/date, service/customer summary, payment breakdown, paid/part-paid/balance status, download PDF and app link.
- Feedback: five large star targets, optional comment and clear submitted state.
- Expired page: no booking details; short explanation and contact route.
- Legal pages: readable single-column content, visible last-updated date and links between policies.

**Acceptance**
- Random token cannot be guessed or enumerated.
- Guest page exposes only approved fields.
- Receipt amount and status match authenticated app and server data.
- Feedback cannot be submitted twice for one booking.

### Workstream M — Reports, invoices, audit and operational controls

> **Edit required: Enhance.** Extend existing reporting and audit foundations with complete financial/operational reports, invoices, exports and controlled administrative actions.


**Goal:** give management reliable operational and financial visibility.

**Tasks**
1. Complete reports and invoices in first release as confirmed by D17.
2. Include bookings, payments, cash, costs, margins, commission, referrals and separate laundry reporting.
3. Add date filters and appropriate role access.
4. Add export to PDF/CSV where defined by the report.
5. Implement audit-log view for privileged staff.
6. Add manager decision queue and admin configuration controls.
7. Keep double-entry books and delivery notes/geofences in later release as confirmed; asset depreciation is dropped.

**Visual requirements**
- Overview dashboard: concise stat cards, trend/summary charts only where useful, date range control and “updated at” indicator.
- Reports list: report title, description, period, last generated and export action.
- Report detail: summary metrics, table, totals and footnotes explaining calculation.
- Invoice: printable layout with business details, customer, booking, line items, VAT/discount, payments and balance.
- Audit log: actor, action, entity, time and expandable before/after details; avoid exposing secrets or unnecessary personal data.

**Acceptance**
- Report totals reconcile with underlying payment/cost rows.
- Laundry remains separate.
- Only authorised roles can view sensitive financial and audit information.
- Exports use the same filters and totals as the on-screen report.

---

## 7. Role-based home screens and navigation

> **Edit required: Enhance.** Extend the current role-aware navigation and home screens with the complete agreed content for each staff role; retain working shell and route structures.


The architecture specifies different home priorities. Do not give every staff role the same generic dashboard.

| Role | Home screen content | Primary navigation / workspace |
|---|---|---|
| Technician | Today’s jobs, assigned inspection, cash owed, tips | Home, Jobs, Schedule, Cash, Profile; booking Chat only while lead chat is open |
| Customer relations | Tickets/chats waiting, follow-ups due, customer search | Support queue, Customers, Bookings read context, Follow-ups, Profile |
| Sales operator | Follow-ups, New proposal, lead pipeline, commission this month | Dashboard, Leads, Proposals, Follow-ups, My commission, My customers |
| Manager | Decision queue and today’s jobs | Overview, Bookings/Dispatch, Quotes/Inspections, Staff, Commission approval, Reports |
| Admin | Job costs, commission to pay, cash held, staff invites; no job list on home | Overview, Costs, Commission payout, Cash, Staff/Invites, Services, Settings, Reports |
| Laundry operator | Orders by stage, pickups/deliveries, shop cash, machines | Laundry Home, Orders, Machines, Cash, Profile |
| Customer | Next booking, requests, balances, service discovery and support | Home, Services, Bookings, Inbox, Profile |

Navigation should be capability-driven, not merely role-name-driven. The current combined manager role can be split later by changing capabilities without rewriting screens.

---

## 8. Visual screen inventory and component checklist

> **Edit required: Enhance.** Use this as a visual implementation checklist; add missing states/components and mark existing screens as complete only after visual and functional verification.


Use this as the UI design and QA checklist. Every screen must include loading, empty, error, offline (where relevant), disabled and success states.

### Client app

> **Edit required: Enhance.** Preserve the established customer screens and add or refine only the missing visual states, data connections and interactions.

- [ ] Auth and onboarding
- [ ] Home dashboard
- [ ] Category/service catalogue
- [ ] Service detail
- [ ] Dynamic service scope form
- [ ] Search and results
- [ ] Address selection and location
- [ ] Booking review and confirmation
- [ ] Quote request and inspection progress
- [ ] Bookings: Requests / Upcoming / Past
- [ ] Booking detail and crew display
- [ ] Payment method and payment result
- [ ] Balance and payment history
- [ ] Receipt and PDF share
- [ ] Review, tip and skip-tip
- [ ] Inbox, support chat and booking chat
- [ ] Help tickets and reopen
- [ ] Notifications and preferences
- [ ] Referral and promo
- [ ] Recurring plans and visit controls
- [ ] Profile, saved addresses, saved payment methods
- [ ] Security, devices, delete account
- [ ] Guest receipt/feedback web view

### ERP app

> **Edit required: Enhance.** Extend existing ERP screens for each staff role and add missing operational views, empty/error/loading states and capture controls.

- [ ] Sign-in and invite-code onboarding
- [ ] Role-based home for all six staff roles
- [ ] Technician jobs list and job detail
- [ ] Technician schedule
- [ ] Technician task checklist
- [ ] Before/after photo capture and upload queue
- [ ] Inspection list/detail/capture
- [ ] Technician cash and handover
- [ ] Notifications
- [ ] Offline banner and sync queue
- [ ] Customer relations support/ticket queue
- [ ] Sales dashboard, leads, proposals, follow-ups, commission, customers
- [ ] Manager decision queue and dispatch
- [ ] Admin cost entry, staff invites and commission payout
- [ ] Laundry orders, pickups/deliveries, machines and shop cash
- [ ] Profile, device/session and sign-out

### Admin Web

> **Edit required: Enhance.** Retain the existing admin page shell and expand page layouts, tables, filters, drawers, forms and responsive states to cover all workflows.

- [ ] Real staff sign-in and invite acceptance
- [ ] Overview
- [ ] Bookings list and detail
- [ ] Manager decision queue
- [ ] Dispatch and crew assignment
- [x] Quotes and inspections
- [ ] Customers and customer detail
- [ ] Unified support queue
- [ ] Tickets and booking chat read-only view
- [x] Service/category catalogue
- [x] Dynamic form builder and version history
- [ ] Pricing and settings
- [ ] Payments
- [ ] Cash handovers and disputes
- [ ] Job costs and cost completion
- [ ] Commission approval and payout
- [ ] Promos and referrals
- [ ] Recurring plans
- [ ] Reports and invoices
- [ ] Audit log
- [ ] Notification bell/preferences/templates as in release scope
- [ ] Legal content management only if required; public legal pages must be available

---

## 9. Recommended delivery sequence and dependencies

> **Edit required: Optimize.** Reorder implementation around confirmed dependencies, existing completion and risk; do not restart completed phases.


| Phase | Priority | Work | Depends on | Exit gate |
|---|---|---|---|---|
| 0 | P0 | Baseline, repo reproducibility, local DB reset, test inventory | None | All apps and DB can be started from clean setup |
| 1 | P0 | Backend schema/RLS/API completion and contract tests | Phase 0 | Stable contracts and security tests |
| 2 | P0 | Auth, roles, invites, phone standard and account lifecycle | Phase 1 | Customer/staff access proven |
| 3 | P0 | Catalogue, pricing, dynamic forms and service admin | Phases 1–2 | Server-driven catalogue works end-to-end |
| 4 | P0 | Booking lifecycle, quotes, inspections, cancellation | Phases 1–3 | Booking state machine verified |
| 5 | P0 | Technician dispatch, job workflow, offline queue and media | Phases 1–4 | Technician slice accepted on device |
| 6 | P0 | Payments, cash, job costs and commission | Phases 1, 4–5 | Financial reconciliation and audit pass |
| 7 | P1 | Customer relations support, tickets and booking chat | Phases 1–2, 4–5 | All chat/ticket permissions pass |
| 8 | P1 | Notifications and push | Phases 1–2, 4–7 | Push tested on physical devices |
| 9 | P1 | Laundry operator workflows | Phases 1–2; D18 for app customers | Shop order/cash flows accepted |
| 10 | P1 | Promos, referrals and recurring plans | Phases 1, 3–6; D18/D12 dependencies as applicable | Discount and visit generation tests pass |
| 11 | P1 | Guest links, receipts, feedback and legal pages | Phases 1, 4, 6 | Guest privacy and receipt parity pass |
| 12 | P1 | Reports, invoices, audit and Admin Web completion | Phases 4–11 | Role-based reports reconcile |
| 13 | P0 release gate | Full device, browser, security, backup and deployment verification | All release-scope phases | Owner sign-off and release checklist complete |

**Phase status as at 2026-12-13:** phases 0–12 each have code in part; none is device- or deploy-verified; phase 13 is not started. The live slice view, with evidence levels, is in `PLAN_CROSSWALK.md` §4 and §5. Do not quote a phase as done from this table alone.

**Parallel work:** Admin Web page construction can proceed alongside ERP work once the schema and access rules for a module are stable. Do not build against guessed columns or provisional permissions. Client app backend cutover can proceed route-by-route while the staff apps use direct Supabase reads under RLS.

---

## 10. Testing and acceptance strategy

> **Edit required: Enhance.** Add repeatable acceptance coverage around existing automated checks and require browser, local-backend, security and physical-device evidence.


### 10.1 Automated checks

> **Edit required: Enhance.** Extend existing test suites and quality gates to cover every changed contract, role, state transition and failure path.

- TypeScript typecheck for each app.
- Lint for each app.
- Unit tests for phone validation, pricing, forms, state transitions, idempotency, offline queue and notification policy.
- Backend migration replay from an empty local database.
- RLS tests for every role and ownership boundary.
- RPC/Edge Function tests for sensitive writes.
- API contract tests for every Hono route.
- UI tests for critical flows and validation states.

### 10.2 Browser acceptance

> **Edit required: Create.** Introduce a documented browser acceptance runbook and evidence log for client, ERP and Admin Web flows.

- Admin Web at desktop and tablet widths.
- Client web export/gallery at 360, 390 and 430 dp equivalents where supported.
- ERP web export for shell/navigation and role-based routing, but do not treat browser pass as native device acceptance.
- Check console errors, horizontal overflow, keyboard focus, modal/sheet scrolling and responsive tables.

### 10.3 Physical-device acceptance

> **Edit required: Create.** Introduce a real-device test matrix covering permissions, camera/gallery, push, offline behaviour, navigation and layout.

- Android development build for client and ERP.
- iOS development build when signing credentials/device availability permit.
- Camera and photo-library permission and upload.
- Expo push delivery and notification tap routing.
- Deep links and guest links.
- Offline job action queue, app termination/reopen, retry and conflict resolution.
- Safe-area, keyboard, font loading, status bar, bottom navigation and splash.
- Mobile money provider sandbox only after provider selection; fake gateway tests before that.

### 10.4 Security and data integrity

> **Edit required: Enhance.** Expand existing RLS/RPC checks into a complete role-and-ownership matrix, including negative tests and audit verification.

- Customer cannot read another customer's booking, address, payment, chat or media.
- Technician sees only assigned jobs and approved customer fields.
- Sales operator sees only own leads, proposals and customers.
- Customer relations cannot confirm bookings or perform restricted changes.
- Manager-only confirmation/decision rules are enforced server-side.
- Admin-only job costs and staff administration are enforced server-side.
- Payment and audit rows are append-only/corrected through new records.
- Guest link never exposes technician phone or full address.
- Deleted customer personal data is blanked while financial records remain.
- Phone-number rules are consistent across all apps and server interfaces.

### 10.5 Definition of done

> **Edit required: Optimize.** Make completion criteria measurable and consistent: code, automated tests, backend verification, browser acceptance and device acceptance must be tracked separately.


A feature is not “done” merely because its screen exists. Mark it complete only when:
1. UI is implemented using the shared theme.
2. Loading, empty, error, success and offline states are handled.
3. Data contract and validation are implemented.
4. Permissions are enforced in the database/server.
5. Automated tests pass.
6. Browser/native acceptance is completed as appropriate.
7. Documentation and progress ledger are updated.
8. No conflicting legacy behaviour remains.

---

## 11. Project progress register

> **Edit required: Enhance.** Maintain this as the live implementation record; update statuses, evidence, owners and dates as work proceeds.


This register deliberately separates **already existing progress** from **new implementation work**. Update the date, evidence and status when a task changes. Do not mark a feature “verified” based only on file existence.

### 11.1 Baseline progress as at 24 November 2026

> **Edit required: Enhance.** Preserve this dated baseline as a historical snapshot and append newer dated snapshots rather than silently overwriting it.


| Area | Baseline progress | Status | Evidence / notes |
|---|---:|---|---|
| Architecture decisions | 20/25 = 80% | 🟨 | Five decisions remain: D18, D19, D21, D22, D23. Some sub-decisions remain open inside confirmed areas. |
| Client app | 68.9% weighted; screen builds 100% | 🟨 | 40 page builds exist; Phase 1 closed; 15 suites / 112 tests reported passing; 0/40 pages device-verified. |
| ERP app | 13/19 checklist items (~68%) | 🟨 | Foundation and technician slice exist; native/device pass, push, inspection capture and sales screens remain open. |
| Admin Web | ~3/7 checklist areas (~43%) | 🟨 | React/Vite shell, auth and core operational live reads exist; support, forms, reports, audit and remaining real-data pages remain. |
| Backend | ~78% of M2 scope | 🟨 | Migrations, RLS, RPCs, seed and Hono routes exist; media/payment/wallet/referral/review/push routes and webhook/integration work remain. |
| Setup checklist | 24/42 | 🟨 | Use `Technician_App_Setup_Checklist.md` as the detailed task ledger. |
| ERP release readiness | Partial | 🟨 | Use `erp-app/ERP_Release_Readiness_Checklist.md`; browser proof is not native proof. |

**Snapshot — 2026-11-25, later session:** 28 tracked items — 0 ✅, 3 🟦 (A1, A2, F1), 18 🟨, 7 ⬜ (C2, G1, H1, J1, K1, M2, Z1). G3 moved ⬜→🟨 (cost approval, commission and the console Costs page), I1 gained the console Support inbox, E2 gained the server-backed quote-request pipeline, and the console now refreshes itself from Supabase realtime (`lib/live.ts` + a live pill in the topbar). Partial credit (✅ 1 · 🟦 0.75 · 🟨 0.5 · ⬜ 0) gives 10.25 + 9 = **19.25 → ~69% of the plan register**; still 0 release-verified. **Decision count reconciled (2026-11-25):** **18/25 decided (72%)** — D1–D10, D13, D14, D15, D16, D17, D20, D24, D25. Open: D11 (late fees, tips, promos, referrals), D12 (payment gateway and SMS provider), D18 (laundry for app customers), D19 (legacy data), D21 (live tracking), D23 (staff GPS trail). D22 (admin-web on Vite + React) is implemented and in production use but has no written decision text, so it is counted as neither. The earlier “20/25” line above counted D11/D12 as decided and the client alignment file's 🚫 rows as undecided; both were wrong — D13–D17 are decided in this plan and D11/D12 are not. 

**Snapshot — 2026-11-28, final-phase session:** 28 tracked items — 0 ✅, **5 🟦** (A1, A2, F1, C2, M2), 19 🟨, 4 ⬜ (G1, H1, K1, Z1). Partial credit (✅ 1 · 🟦 0.75 · 🟨 0.5 · ⬜ 0) gives 3.75 + 9.5 = **13.25/28 ≈ 47%**; 24 of 28 items now have some implementation and none is release-verified. C2 and M2 were checked through the local API, and M2 additionally in headless Chrome; the client delete screen still has no device pass. The untouched batch is now the money/provider tail and the release gate: G1, H1, K1, Z1.

**Snapshot — 2026-11-28, G1 payments session:** 28 tracked items — 0 ✅, **6 🟦** (A1, A2, F1, C2, G1, M2), 18 🟨, 3 ⬜ (H1, K1, Z1). Partial credit (✅ 1 · 🟦 0.75 · 🟨 0.5 · ⬜ 0) gives 4.5 + 9 = **13.5/28 ≈ 48%**; 25 of 28 items have some implementation, none is release-verified. G1 landed as a provider-neutral payment adapter with a fake provider, a `payment_intents` table, one replay-safe settlement function and a signed webhook, with the client creating and polling intents; 15/15 backend contract tests pass. The M2 and C2 follow-ups were also closed (audit page at 1280/1024, delete screen in Expo web). The untouched batch is now the laundry workspace (H1), promo/referral workflows (K1) and the release gate (Z1).
**Snapshot — 2026-11-28, K1 promos/referrals session:** 28 tracked items — 0 ✅, **6 🟦** (A1, A2, F1, C2, G1, M2), 20 🟨 (K1 moves here), 2 ⬜ (H1, Z1). Partial credit gives **14/28 = 50%**; 26 of 28 items have some implementation and none is release-verified. K1 landed as configurable `promo_codes`/`promo_redemptions`, a `referral_credits` ledger, a stable code per profile, claim and first-completion settlement functions, API routes for dashboard promos and referral redemption, live client Home/Promotions/Refer screens and a live admin Promos page with an App-carousel toggle. A corrective migration fixed shared-code redemption, the credit upsert index and `promo_apply`. Verified by `backend npm test` 19/19, client tsc, admin typecheck + build; no device/browser pass yet. The untouched batch is now the laundry workspace (H1) and the release gate (Z1).

**Snapshot — 2026-11-28, K2 technician turnaround:** dispatch is now guarded by a 30-minute turnaround between jobs. `20261128200000_technician_turnaround.sql` defines one interval constant and a conflict reader over live assignments (removed assignments and cancelled bookings excluded), then `assign_technician` refuses a booking that starts less than 30 minutes after another job's expected finish, naming the existing reference and window. The customer schedule (`GET /availability`) and fixed-price booking capacity use the same buffer, so a slot the desk would refuse is not offered. Verified by `backend npm test` 20/20, including the exact 30-minute boundary and a direct RPC refusal. Only backend files changed; no client, ERP or admin code was touched.

**Snapshot — 2026-11-29, team assignment and identity fixes:** a booking now carries a crew of one lead plus helpers. `20261128203000_assign_booking_team.sql` replaces the crew atomically, checks every member against the 30-minute turnaround (on both sides of the job), keeps a single lead, removes members omitted from the team and preserves accepted/started statuses. The admin booking drawer picks the lead and helpers and saves through the RPC; the customer booking detail shows **Technicians** as circular avatars with names in a horizontally scrollable row, synced from the full assignment list. The admin no longer fabricates `@gabfix.ug` customer emails, and chat titles use first names: `Geoffrey (Customer)` in the ERP and `Daniel (Gabfix Team)` in the client. Verified by `backend npm test` 21/21 plus admin, client and ERP typechecks; no browser/device pass of the new picker or avatar row yet.

**Snapshot — 2026-12-13, codebase audit (no runtime re-test):** 28 tracked items — 0 ✅, **8 🟦** (A1, A2, B2, C2, F1, G1, H1, M2), 19 🟨, 1 ⬜ (Z1). Partial credit gives **15.5/28 ≈ 55%**. The audit read the repository, not a running system. It found 14 migrations and several features the register did not record: Pesapal (12-04), Google auth security (12-05), form snapshots (12-06), device sessions (12-06), owner codes and SMS events (12-07), support/assignment push and technician skills (12-10), device-token registration and phone verification (12-11), admin company notifications (12-12, untracked). B2 moved 🟨→🟦, H1 ⬜→🟦, and B1/C1/G1/I1/J1/L1/M1/Z1 gained corrected evidence. No item is device- or deploy-verified. The client figure quoted in §11.1 (68.9%) is stale; the client's own ledger reports 81.5% measured on 2 Dec. See `PLAN_CROSSWALK.md`.

**Snapshot — 2026-11-25, end of session (append-only reading of §11.3):** 28 tracked items — 0 ✅, 3 🟦 (A1, A2, F1), 17 🟨, 8 ⬜ (C2, G1, G3, H1, J1, K1, M2, Z1). Partial credit (✅ 1 · 🟦 0.75 · 🟨 0.5 · ⬜ 0) gives **28 items ≈ 10.75 → ~38–40% of the plan register**; 20 of 28 items have some implementation, none is release-verified. The customer→booking→quote→inspection→dispatch→job→cash slice is the part that is nearly built (browser/local only) and the untouched batch is the money/provider/audit tail (G1, G3, H1, J1, K1, M2). Decision counts are inconsistent across documents: this table records 20/25 decided while `client-app/Client_App_Ecosystem_Alignment.md` lists 15 confirmed plus D22 implemented (16/25); reconcile before quoting a decision percentage again. |

### 11.2 Existing changes credited to the project

> **Edit required: Enhance.** Continue crediting verified repository work so teams do not rebuild it; link each credited item to its acceptance evidence where available.


**Client app**
- [x] Expo/React Native customer app and 40 page builds.
- [x] Canonical design tokens, shared styles and client UI specifications.
- [x] Dynamic form engine and seed schemas.
- [x] Mock API server and client REST contract.
- [x] Style gate and responsive `/dev` gallery.
- [x] Booking, quote, payment, wallet, review, tip, support, ticket, plan and referral screen/store foundations.
- [x] Shared bottom-sheet shell and booking draft-exit guard.
- [x] 07-only phone standard and copied helper logic.
- [x] Phase 1 quality checks reported passing: typecheck, lint, 15 Jest suites / 112 tests and style check.
- [ ] Physical-device verification of the 40-page set.

**ERP app**
- [x] Expo Portal project, app identity, logo/icon and splash.
- [x] Client-derived theme tokens and fonts.
- [x] Supabase auth/session foundation and role/capability gates.
- [x] Role-filtered app shell and bottom navigation.
- [x] Home, Jobs, Job detail, Schedule, Cash, Notifications and Profile routes.
- [x] Job status lifecycle and server RPC integration.
- [x] Cash payment entry and handover/dispute foundations.
- [x] Offline action queue, sync manager and query persistence.
- [x] Job photo component and storage helpers (capture still needs device verification).
- [ ] Native device pass, push, inspection capture, sales workspace and full role home coverage.

**Admin Web**
- [x] React/Vite app and shared page shell.
- [x] Sidebar, topbar, login, UI primitives, charts and assignment dialog.
- [x] Overview, Bookings, Cash, Cleaners, Customers, Payments, Promos, Reports, Services and Settings page files.
- [x] Supabase client/auth and role mapping.
- [x] Live reads for core operational entities listed in §4.3.
- [x] Client-aligned palette and typography.
- [x] Typecheck and production build reported passing.
- [ ] Remaining mock-to-live conversion and full module workflows.

**Backend**
- [x] Supabase local project config and migrations.
- [x] Core tables, RLS, helper functions, RPCs, audit triggers and storage buckets.
- [x] Seed data and successful local reset reported.
- [x] Hono `api` function and local routes for health/profile/catalogue/services/search/availability/bookings/quotes/support/notifications.
- [x] Idempotent booking write smoke test.
- [x] Booking create enforces 3-hour same-day lead and technician availability/capacity server-side; idempotency replay preserved.
- [x] Category form definitions seeded from client schemas (7 categories); booking create validates answers against stored current definition and writes `booking_form_snapshots` with server-selected definition/version.
- [x] Booking media contract: `booking_media` table with RLS, signed upload target/complete/refresh/delete routes, upload targets returned by `POST /bookings`, and server-side 10-item/25 MB/30 s-video/mime checks. Local smoke: upload → complete → refresh 409 → delete 200; 11th item, oversized video, 30 s+ video and unsupported mime all 400.
- [x] Receipts desk-issue policy fixed: desk/admin/CR can issue a receipt for a booking (issued_to must be that booking's customer); customer insert still 403.
- [ ] Complete remaining client API routes and provider integrations (auth, payments/wallet/receipts, security/sessions, referrals, reviews, push).
- [ ] Complete full role-by-role RLS and storage negative test suite.

### 11.3 New implementation progress tracker

> **Edit required: Enhance.** Use the tracker to record owner, status, evidence, dependencies and completion date for each new or modified task.


Status legend: `⬜ Not started` · `🟨 In progress` · `🟦 Ready for verification` · `✅ Verified` · `🚫 Blocked`

**Single live register (D-W1, 2026-12-19):** this is the only live §11.3 register. The second register in `Gabfix_Architecture_Implementation_Plan_with_Edit_Classifications.md` is retired and receives no further changes.

**Live cross-plan view and code audit (2026-12-13):** see `PLAN_CROSSWALK.md`. It maps these items to the client plan, defines evidence levels, and lists work found in the code but not yet recorded here.

**Snapshot — 2026-12-19, first full watcher run:** see `Master_Watcher_Plan.md` §6.2 and §11. Database rebuilt from the repository (99 migrations + seed); measured score **51.8%** (A1 to E3; S-1 approved by D-W3). Old client baseline figure (68.9%) is history; current client gauge is 81.5% (2 Dec), to be re-scored in Wave 2.

**Snapshot — 2026-12-27 and 2026-12-28 light watcher runs:** score **56.1%** (no register level changed). Backend suite on the local stack: 164 tests, 154 pass, 0 fail, 10 skipped (`builds/backend-test-2026-12-28c.log`); local migration `20261226100000_service_image_focus.sql` applied to the stack. Route inventory §11.5b refreshed: 94 registrations over 85 paths (new: `GET /geocode/reverse`, `DELETE /bookings/:id/guest-link`). Checks 2026-12-27: client `tsc` 0 and Jest 31 suites / 218 tests pass; admin typecheck + build 0; erp `tsc` + `lint` 0. Evidence unchanged for A1 (clean rebuild), A2 (baseline logs), B1 (route map), B3 (role matrix closed in `Master_Watcher_Progress.md`), D1 (size-based pricing + image focus), D2 (price override), E1 (transition tests), E2 (quote expiry verified), E3 (staff booking API + admin form, 4 tests), K2 (recurring plans, 6 tests), L1 (guest receipt parity + revoke route), M1 (ratings from real reviews, 10 tests), Z1 (org production AABs up to 1.0.11, not installed or scanned). `admin-web/src/styles/theme.css` committed `b027407`; two env-dependent backend test fixes committed `fa90377`; docs committed `845771d`. Open: Wave 1 device items and keys, browser pass of admin pages, owner decisions, S-8 approval.

| ID | Work item | Status | Owner | Evidence / next action |
|---|---|---|---|---|
| A1 | Clean local setup and migration replay | ✅ | Backend | 2026-12-19: `supabase db reset` rebuilt the local database from the repository (99 migrations + seed, exit 0), tree clean with 99/99 migrations tracked |
| A2 | App-level typecheck/lint/test baseline | 🟦 | App leads | 2026-12-19 baseline: client tsc pass, Jest 30 suites / 205 pass; admin typecheck + build pass; ERP tsc pass, expo-doctor 1 check failed (dependency advice); backend 123 tests: 110 pass, 3 fail (1 transient passed on retry, 2 real), 10 skipped |
| B1 | Complete Hono route inventory and contract map | 🟨 | Backend | Route-by-route client map recorded in §11.5. Media targets/complete/refresh/delete now live and smoke-tested. `GET /quotes` now enriches each RLS-filtered quote with its booking reference/status/scheduled start and service name (service-role read scoped to the already-visible booking ids), verified 200 as admin; `POST /bookings` opened to hourly/quote requests without the lead/capacity gate. All of these now have routes (payments and Pesapal, wallet, sessions, referrals, reviews, guest links, chat archives, technician location); only scheduled/provider handlers remain uneven. The §11.5 route map is stale and must be refreshed. Push token lifecycle landed locally (`POST /device-tokens`, client registration on every signed-in launch) and `GET /bookings`/`GET /quotes` now carry the assigned crew. |
| B2 | Complete missing client API routes | 🟦 | Backend | **2026-12-13 audit:** routes exist for auth (including Google exchange), payments and Pesapal, wallet, receipts, sessions and login activity, referrals, reviews, push tokens, support tickets, guest links, chat archives, Places and technician location, and the contract suites cover them. Remaining: device pass. |
| B3 | Full RLS and negative permission tests | 🟨 | Backend | Receipts desk-issue policy fixed and checked positive/negative (desk 201, customer 403, wrong issued_to 403). `booking_media` RLS added. Quotes, support threads and notifications now have positive/negative contract tests (customers see only their own). Full role-by-role negative suite still open. |
| C1 | Customer/staff auth and invite lifecycle | 🟨 | Backend + apps | **2026-12-13 audit:** staff access codes, owner access codes, staff phone setup, Google auth security, device sessions/revocation and phone verification are in code with tests (staff-access 45, phone verification 5 + HTTP, Google 2, owner codes 2). Remaining: staff deactivation, device reset, biometric login, and a device pass of sign-up → OTP → Google → 2FA. |
| C2 | Permanent deletion flow | 🟦 | Backend + client | `20261128130000_account_deletion.sql`: `account_deletions` (HMAC phone code, kept-booking count, desk read), `account_deletion_blockers()` and `account_deletion_status()` for the app screen, and `finalise_customer_deletion()` (service role only, re-checks blockers inside the transaction, blanks profile/addresses/tokens/message text/review comments/booking name snapshots, keeps bookings, payments, referrals and audit). `GET /account/deletion` + `POST /account/delete` (password re-checked through a real Supabase sign-in, Auth user removed last so every session ends). Client `app/profile/delete-account.tsx` shows blocked states and confirms with the password. Verified by `backend npm test` 14/14 and a live probe (409 with a live booking, 200 after cancel, later sign-in 401, profile blanked, 64-hex phone code). The screen was opened in the Expo web build as `customer@gabfix.ug` with live blockers (2 upcoming bookings, UGX 200,000 owed, no page errors). Remaining: native device pass and an admin view of the deletion record. |
| D1 | Server-driven catalogue and pricing cutover | 🟨 | Backend + client + admin | Client reads categories/services/detail via API with bundled fallback; 7 category form definitions seeded and booking create validates answers/writes server-selected snapshots; booking media metadata/signed uploads now server-owned. Service-level definitions can now be authored in the admin form builder; client form-version cache is in place. Admin catalogue CRUD now authors categories/services with images; the API drops services whose category is hidden from `/catalogue`, `/services/:slug`, `/services/:slug/form` and `POST /bookings`. Remaining: definition migration when answers reference removed fields. |
| D3 | Admin catalogue CRUD (categories + services) | 🟨 | Admin Web | New `admin-web/src/pages/Catalogue.tsx` + `lib/catalogue.ts`: category tree (parent/nest, display order, collapse), services table with search/visibility filters, category and service editors (name, slug, description, image, parent, pricing mode, price/rate, duration, skill, popular rank, tag, active toggle), image upload to the public `service-icons` bucket. Deactivation is the delete; no hard delete in the UI. CRUD path verified through the same REST/RLS surface the page uses as `admin@gabfix.ug` (category create/update + service create/update + public catalogue read + `service-icons` upload/read/delete). Page now browser-verified in headless Chrome as `admin@gabfix.ug`: category create, service create in that category, inline visibility toggle, search filter, and drag reorder persisted `display_order` and re-rendered the tree. The browser pass also found and fixed a shared-modal defect (`.page` has an entrance-animation transform, so the fixed backdrop sized to the page; `Modal` is now portalled to `document.body`) plus wrapping price cells. Changing a service's pricing mode now warns before it lands (`Save anyway` in the footer, `.form-warning` text) and states that past bookings keep their recorded price and mode; browser-verified that the warning blocks the first save and that cancelling leaves the row unchanged. Remaining: services have no order column so only categories reorder (services stay by name/`popular_rank`). |
| D2 | Admin form builder and version history | 🟨 | Admin Web | `admin-web/src/pages/Forms.tsx` + `components/FormBuilder.tsx`: category/service picker, section/field palette (9 field types), reorder, required toggle, option minutes/quote flags, conditional rules, disabled mobile preview, `validateSchema` gate, publish-as-new-version (retire-then-insert), version history with restore-as-new-version. Publish path verified through REST as admin (v1 retired → v2 served by `GET /services/:slug/form` → restored); no in-browser click-through yet. Remaining: service-specific definitions authored by the business, answer migration on field removal. |
| E1 | Booking state machine and history | 🟨 | Backend + apps | Add exhaustive transition tests |
| E2 | Quotes and optional inspections | 🟨 | Backend + admin + ERP | Quote requests now reach the desk from every path: migration `20261125200000_quote_request_pipeline.sql` adds an after-insert trigger on `bookings` that opens the `quotes` row (`status='requested'`, `requested_by`) whenever a booking lands as `requested`, with a backfill for existing ones (probe booking confirmed the trigger; `GBX-457691` gained its row). Client side: the custom request form now submits through `POST /bookings` (`lib/api/quotes.ts` `submitQuoteRequest`, details/property/size/frequency folded into the notes the desk reads), `lib/api/quotes.ts` `fetchMyQuotes` reads `GET /quotes` (which now also returns booking reference, scheduled slot and service name), `store/quotes.ts` gained a server list + `syncQuoteRequests()` refreshed on the Bookings tab and after a quote booking, and `components/booking/server-quote-card.tsx` renders it with the desk's status (Awaiting quote / Inspection needed / Quote ready / Accepted …). Quote bookings no longer enter Upcoming as a fake booking (D6). `POST /bookings` also stops applying lead time and capacity to hourly/quote requests — the desk confirms the slot while pricing. Console: `requested` already maps to the **Pending** chip in `lib/queries.ts` and the request is in the Quotes & inspections queue. **The customer, not the desk, decides on a priced quote** (2026-11-25, later): `POST /quotes/:id/respond` (customer-only, ownership-checked) accepts or declines a `quoted` quote; accepting writes `quotes.status='accepted'` + `responded_at`, sets `bookings.total_price` to the quoted amount, moves `requested`/`awaiting_confirmation` → `confirmed` with a `booking_status_history` row (“Customer accepted the quote.”) so the job joins the normal confirmed workflow, and replays idempotently. The desk's `Mark accepted` / `Mark declined` buttons and their `recordQuoteResponse` write are removed from `admin-web/src/pages/Quotes.tsx` — the console shows the outcome only. Client: `components/booking/server-quote-card.tsx` renders **Accept quote** / **Decline** (decline asks first) on a `quoted` request, adds the accepted order to Upcoming, and `store/quotes.ts` `syncQuoteRequests()` also graduates an accepted quote into a local upcoming booking when this device missed the tap; Bookings → Requests now renders server and legacy requests in one newest-first list (no separate header block), with accepted ones leaving the list. Verified through the API as `customer@gabfix.ug`: accept → quote `accepted`, booking `confirmed`, total 95,000 and the history row; replay 200, decline-after-accept 409 `quote_not_ready`, unknown quote 404, bad action 400; probe booking/quote deleted. Open: quote expiry job, a push when the desk sends the price. `admin-web/src/pages/Quotes.tsx` + `lib/quotes.ts` list open/quoted/closed quotes with booking, customer, service, amount, inspection state and age; detail modal sends a priced quote (`quoted` + expiry + `prepared_by`), opens an inspection (`required` + note), schedules it (`scheduled` + inspector + time) and records phone accept/decline. A submitted inspection now renders read-only in the quote (`Report submitted …`, notes, checklist chips with issues in red, measurements, recommended hours/crew) and the desk can no longer overwrite the technician's report — the old `updateInspectionNotes` editor and its write path are gone; submission itself is the `submit_inspection` RPC (F3). Browser-verified as admin against live tables (send 180,000 → inspection requested → scheduled with Daniel Cleaner) and, later, a technician-submitted report read back in the quote modal. Still open: customer-side accept/decline screens, quote expiry job. |
| E3 | Staff-created booking confirmation/cancellation | 🟨 | Backend + admin + ERP | `admin-web/src/pages/Approvals.tsx` + `lib/approvals.ts`: four KPIs (awaiting confirmation, cancellation requests, value to confirm, oldest waiting), search, a staff/sales bookings table with Confirm/Cancel and a cancellation-requests table with Approve/Decline, all through one decision modal (reason required for a cancel, optional note). Writes go through `confirm_booking`, `cancel_booking` and `decide_cancellation_request` (security definer, capability-checked) so `booking_status_history` keeps the trail; support stays read-only. Browser-verified as `admin@gabfix.ug`: confirmed a desk booking, cancelled another with a reason, approved one cancellation request and declined another — statuses, `cancel_reason`, request `status`/`decision_note` and three history rows all landed, and the queue emptied. The confirm dialog can dispatch in the same step: an optional technician picker calls `assign_technician` right after confirmation, with a partial-success message if only the assignment fails. Verified in the browser: GBX-APV1 confirmed with Daniel Cleaner chosen → booking `confirmed`, one `job_assignments` row (`lead`, `assigned`) and the history row. `assign_technician` is also idempotent now: it updates an existing `(booking, technician)` row (reviving a removed one) and hands the lead over cleanly instead of colliding with `job_assignments_booking_id_technician_id_key` / `job_assignments_one_lead`. |
| F1 | Technician job flow | 🟦 | ERP + backend | Browser verified; native acceptance pending |
| F2 | Offline sync and conflict handling | 🟨 | ERP + backend | Device network-loss/recovery tests |
| F3 | Inspection technician workflow | 🟨 | ERP + backend | New ERP `inspections` stack (`index` list split into To do / Reports sent, `[id]` capture screen) reading scoped RPCs `my_inspections()` and `inspection_detail(uuid)` — an inspector is not covered by `can_view_booking`, so the policy was not widened. The capture screen shows what the desk asked for, customer with tap-to-call, address, a five-item checklist (Fine/Issue toggles), findings, recommended hours/cleaners, and submits through `submit_inspection` which moves the quote to `inspected`; an already-submitted report renders read-only. Home shows an “Inspection visits · n waiting” card that opens the list. Web-build verified end-to-end as `tech1@gabfix.ug`: list (open + sent), detail, issue flag, notes/hours/crew, submit → inspection `submitted`, quote `inspected`, checklist JSON stored. Photos and video attach from the capture screen (`inspection-evidence.tsx` + `lib/inspection-media.ts`) into the private `inspection-media` bucket at `<inspection_id>/<file>` with an `inspection_media` row (`kind` photo or video; the video pill takes a library clip up to 90 s), and the quote report shows photos as signed-URL thumbnails and video as an inline player; measurements (floor area, rooms, ceiling height) are collected on the report and stored as label → value. Verified: the submitted report carried `{"Floor area (m²)":"68","Rooms":"4","Ceiling height (m)":"2.8"}` and the desk modal rendered the measures plus the photo; the upload/insert path was driven with the component's own calls as `tech1@` (storage 200, row inserted with `uploaded_by`, signed URL 200). Submitted reports stay locked: the desk records a correction as an `inspection_addenda` row (`Add an addendum` in the quote modal, capability-checked by the existing policy) instead of editing the inspector's words, and the ERP report shows them in a "From the desk" card. Verified: an addendum saved from the console (`author_id` = the admin profile) and rendered in both apps. Remaining: native device pass (neither picker can be driven headlessly). |
| G1 | Payments adapter and webhook | 🟦 | Backend + client | **2026-12-13 audit:** a `pesapal` adapter now sits beside `fake` (`payment-gateway.ts`; sandbox and live URLs, IPN registration, `GetTransactionStatus`), with `20261204090000_pesapal_gateway.sql` (`checkout_url`, `payment_gateway_ipn`) and 10 adapter tests. Local default is still `PAYMENT_PROVIDER=fake`. A sandbox run with real keys is the next gate. `20261128150000_payment_intents.sql`: `payment_intents` (booking, customer, amount, method, kind, provider reference, retry key, status, expiry, linked payment) with RLS for the customer and the desk; `payment_intent_settle()` is the only settlement path (service role, amount must match, replay-safe, returns paid/balance from payment rows) and `payment_intent_fail()` closes a declined or expired attempt. `backend/supabase/functions/api/payment-gateway.ts` is the provider-neutral adapter (`createIntent`, `verifyEvent`) with a fake provider that approves instantly unless `FAKE_GATEWAY_AUTO_APPROVE=false`. Routes: `POST /bookings/:id/payments/intents` (ownership, balance check, `Idempotency-Key` returns the same attempt), `GET /payments/intents/:id` (app polling, desk readable) and `POST /payments/webhook` (public, HMAC-SHA256 over `timestamp.body`, 5-minute skew, amount and reference matched, a repeated callback writes one row). Client `recordBookingPayment` creates an intent, polls to settlement and reuses the attempt key on retry. Verified by `backend npm test` 15/15. The console Payments page now lists pending and declined attempts from `payment_intents` (provider reference shown, Retry/Reconcile on failures) and orders the whole table newest first on the real timestamp. Remaining: a real provider adapter once D12 is decided, wallet/tip intents. |
| G2 | Cash handover/dispute full workflow | 🟨 | ERP + backend + admin | Technician `record_cash_handover` and the desk `confirm_cash_handover(p_technician, p_amount, p_note)` RPC (capability `confirm_cash`, stamps `confirmed_by`/`confirmed_at`) are in, and the console's "Mark remitted" goes through it: the earlier direct insert was refused by the `handovers insert` policy, which only covers the technician's own row. Verified: admin RPC inserts and technician call refused `42501`, console click moved the technician to `Settled / Remitted`. Open: dispute resolution and the full end-to-end role test |
| G3 | Job costs and commission | 🟨 | Admin + backend + ERP | `20261125201000_job_costs_commission.sql` adds `cost_status`, `job_costs.status/approved_by/approved_at/decision_note`, `technician_profiles.commission_rate` (default 40%), capability `approve_job_costs` for manager+admin, and three security-definer RPCs: `add_job_cost` (entry stays admin-only), `decide_job_cost` (approve/reject with note) and `job_cost_overview` (per job: revenue, approved costs, pending count, crew, lead rate, commission, margin, `commission_ready` = completed + no submitted costs + a lead exists). `20261125203000_job_cost_lines.sql` adds `job_cost_lines` for per-line history. New console page `admin-web/src/pages/Costs.tsx` + `lib/costs.ts`: four KPIs (costs to approve, jobs with open costs, commission payable, costs recorded), a decision queue with approve/reject modal, a job table with revenue/costs/commission/margin/status, an admin "Add cost" row and a full cost history. Browser-verified in headless Chrome (realtime row, approve through the modal). Verified through the RLS surface the page uses as `admin@gabfix.ug`: cost added (`submitted`) → overview showed pending 1 and commission held → approved with note → overview costs 15,000, margin 12,000, pending 0 on that line, `job_cost_lines` named the approver; probe rows deleted. Two SQL defects found this way and fixed: `max(uuid)` in the crew aggregate and a text→`cost_status` cast in `decide_job_cost`. Open: technician commission payout screen, ERP entry screen using the same RPC. |
| H1 | Laundry operator workspace | 🟦 | ERP + backend | Built 2026-11-30 (D18 scope): ERP routes `laundry/index`, `new`, `[id]`, `machines`, `prices` and `erp-app/src/lib/laundry.ts`, with order lines, price list, `LDY-` reference and derived totals. Browser and device pass still open; see `Session_2026-11-30_Laundry_Workspace_Checklist.md`. |
| I1 | Support queue, tickets and booking chat | 🟨 | Client + admin + ERP + backend | **2026-12-13 audit:** support tickets, ticket attachments, the support conversation, chat archives and support push now exist (`support_tickets`, `/support/tickets*`, `/chat-archives`, `20261210120000_support_message_push.sql`, admin `Support.tsx` + `lib/tickets.ts`). Open: ticket escalation, redaction rules, device push. New console inbox `admin-web/src/pages/Support.tsx` + `lib/support.ts`: conversation list (customer, last message, status, category, reference, unread flag) newest first, thread panel with sender-aware bubbles, reply composer that writes `support_messages` and moves the thread to `waiting_on_customer`, plus Mark resolved / Reopen / Waiting on customer and a staff read timestamp. Uses the existing `is_desk()` RLS (no policy change). Verified with the page's own calls as `admin@gabfix.ug` against a probe thread: queue listed it, thread read, reply inserted, status moved to `waiting_on_customer`; probe conversation deleted (cascade). Open: notifications to the app on a desk reply, support-only assignment, ticket escalation. |
| J1 | Push notification delivery | 🟨 | Backend + mobile | **2026-12-13 audit:** device-token registration (`20261211090000_register_device_token.sql`, `POST /device-tokens`), support push, assignment push and ERP registration are in code. Real delivery to a phone is still the gate. `20261125204000_quote_expiry_and_push.sql` adds `queue_expo_push()` + a `quotes` trigger: sending a price (or expiring one) inserts the in-app notification and queues an Expo push to every registered `device_tokens` row through `pg_net`. `POST /device-tokens` registers a handset (reassigning the token when the device changes account) and the client calls it after sign-in when permission is granted. Verified locally: trigger wrote the notification, `pg_net` reached `exp.host` (200; fake token rejected) and the route answered 201/400/401. Real delivery to a phone still needs an EAS build/device token. |
| K1 | Promo/referral server workflows | 🟨 | Backend + admin + client | Eligibility and redemption are live and tested (19/19); fixed-price promos redeem at booking, hourly/quote promos are held until quote acceptance, review/confirmation show the server discount, and the admin Promos flow is Playwright-verified. Credits are recorded in a ledger; payout rail waits on D11. Client visual pass remains |
| K2 | Recurring plans and visit scheduler | 🟨 | Backend + client + admin | D16 confirmed; verify scheduler and visit idempotency |
| L1 | Guest links, receipt and feedback | 🟨 | Backend + client + admin | **2026-12-13 audit:** the guest API is built (`POST /bookings/:id/guest-link`, `GET /guest/:token`, `GET /guest/:token/data`, `POST /guest/:token/feedback`, `GET /guest-feedback`), plus receipts. No guest screen exists in the client or admin app yet, and PDF parity is unverified. |
| M1 | Reports and invoices | 🟨 | Admin + backend | **2026-12-13 audit:** `admin-web/src/pages/Reports.tsx` computes six reports from loaded rows (no sample data). No invoice code or table was found. Report totals are unverified against the ledger. |
| M2 | Audit log UI and export | 🟦 | Admin + backend | `admin-web/src/pages/Audit.tsx` + `lib/audit.ts`, backed by the owner-only `audit_log_page()` (server-joined actor because the `profiles` FK was dropped), `audit_log_tables()` and `audit_log_summary()`. Filters cover entity, action, actor name, record id and an inclusive date range; 25-row paging, an expandable before/after diff per row, and a CSV export that reuses the filters (5 000-row cap with a truncation notice). Nav item under Business, owner-only gate, topbar label. Browser-verified as `admin@gabfix.ug` at 1440: 665 events, 9 entities, 174 deletions, 38 filtered payment rows, 39-line CSV matching the filter, no document overflow, no console or page errors; manager and customer get 403. Reviewed at 1280 and 1024 in headless Chrome (25 rows, no document overflow, only the pre-existing favicon 404). Remaining: agreed redaction rules for support/chat text. |
| Z1 | Full device/browser/security release pass | ⬜ | QA + all leads | **2026-12-13 audit:** only web click-throughs exist (6 Dec: devices, login activity, payments at 430×932). No EAS build, no device matrix, no deploy or backup check. The newest migration is untracked, so the database cannot be rebuilt from the repo. |

*The tracker is a working baseline, not a substitute for the per-app checklists. If a per-app checklist has a more precise status or newer evidence, update both records together.*

### 11.5 Client API route map (recorded 2026-11-25)

> **Edit required: Enhance.** Keep this map current as routes are added; it is the B1 gap map used to pick the next backend batch.

| Client call (`client-app/src/lib/api/`) | Hono route | Tables / RPC | Access / RLS | Status |
|---|---|---|---|---|
| `auth.login` | `POST /auth/login` | Supabase Auth, profiles | anon; email or `07` phone identifier | ✅ Local contract test |
| `auth.register` | `POST /auth/register` | Auth + profiles trigger | anon; phone-first accounts get `<phone>@phone.gabfix.ug` | ✅ Local contract test (201, duplicate 409) |
| `auth.requestOtp` / `auth.verifyOtp` | `POST /auth/otp/request`, `/auth/otp/verify` | `phone_otp_codes`, Auth magic-link verify | anon; hashed code, 10 min, 5 tries, 60 s resend; **no SMS delivery yet (D12)** — the local stack echoes `debugCode` | ✅ Local contract test (log/echo → session, replay 400) |
| `auth.refreshSession` | `POST /auth/refresh` | Supabase Auth | anon | ✅ Local contract test |
| `discovery.getServiceCategories` | `GET /service-categories` | categories | public (service role) | ✅ Local smoke |
| `discovery.getServices` | `GET /services` | services + categories + form defs | public | ✅ Local smoke |
| `discovery.getService` | `GET /services/:slug` | services, categories, service_form_definitions | public | ✅ Local smoke |
| `forms.loadFormDefinition` (new) | `GET /services/:slug/form` | service_form_definitions (service-level, else category-level) | public | ✅ Local contract test; client caches per service for 24 h |
| `discovery.searchServices` | `GET /search?q=` | services (in-memory filter) | public | ✅ Local smoke |
| `availability.getAvailability` | `GET /availability?service=&date=` | services, technician_profiles/skills/availability/overrides, job_assignments+bookings | public | ✅ Local smoke (subtraction verified) |
| `bookings.createBooking` | `POST /bookings` | bookings, booking_items, booking_form_snapshots, booking_media, idempotency_keys, services | customer JWT; capacity/lead/form checks; negotiated `form.definitionId` must still be current (409 `form_version_stale`) | ✅ Local contract test |
| `bookings` list/detail (screens call directly) | `GET /bookings`, `GET /bookings/:id` | bookings, items, snapshots, addresses, assignments | caller JWT via RLS | ✅ Local smoke |
| `media-upload` complete | `POST /bookings/:id/media/:mediaId/complete` | booking_media, storage.objects | owner/desk | ✅ Local smoke (uploaded object verified) |
| `media-upload` target (new) | `POST /bookings/:id/media/targets` | booking_media, storage signed upload | owner/desk; ≤10 items, 25 MB, 30 s video | ✅ Local smoke |
| `media-upload` refresh (new) | `POST /bookings/:id/media/:mediaId/refresh` | booking_media, storage signed upload | owner/desk; 409 once uploaded | ✅ Local smoke |
| `media-upload` delete (new) | `DELETE /bookings/:id/media/:mediaId` | booking_media, storage.objects | owner/desk | ✅ Local smoke |
| `tracking.getLiveTracking` | `GET /bookings/:id/tracking` | — (D21 open) | — | 🚫 Blocked on D21 |
| Quotes read (`quotes` screens) | `GET /quotes` | quotes, inspections | caller JWT; booking customer + desk only | ✅ Local contract test |
| Support conversation/messages | `GET /support/conversation`, `POST /support/messages` | support_conversations, support_messages | caller JWT; one conversation per customer (D13), other customers see nothing | ✅ Local contract test |
| Notifications | `GET /notifications`, `PATCH /notifications/:id/read` | notifications | caller JWT; own rows only | ✅ Local contract test |
| App payment (deposit/balance) | `POST /bookings/:id/payments/intents`, `GET /payments/intents/:id` | payment_intents, payments, `payment_intent_settle()` | caller JWT; booking owner or desk; cash excluded | ✅ Local contract test |
| Gateway callback | `POST /payments/webhook` | payment_intents, payments | public; HMAC signature + timestamp, amount-matched, replay-safe | ✅ Local contract test |
| Wallet / receipts | `GET /wallet/numbers`, `POST /wallet/numbers`, `DELETE /wallet/numbers/:id`, `GET /bookings/:id/receipt` | saved_wallet_numbers, receipts | caller JWT; own numbers; receipt owner or desk | ✅ Local contract test |
| Security / sessions / devices | `POST /sessions`, `GET /sessions`, `DELETE /sessions/:id`, `POST /sessions/sign-out-others`, `GET/POST /login-activity`, `POST /device-tokens` | login_events, device_tokens | caller JWT; own sessions and tokens | ✅ Local contract test |
| Referrals / reviews | `GET /promos`, `GET /promos/:code`, `GET /referrals`, `GET /referrals/:code`, `POST /referrals/redeem`, `POST /bookings/:id/reviews`, `POST /bookings/:id/reviews/photos`, `GET /services/:slug/reviews` | referrals, reviews, promos | caller JWT; own referral and booking reviews | ✅ Local contract test |
| Push token lifecycle | `POST /device-tokens`, `POST /notifications/test-push`, `GET/PUT /notification-preferences` | device_tokens, notification_preferences | caller JWT; own rows | ✅ Local contract test (test push needs a real device token) |
| Support tickets | `GET/POST /support/tickets`, `GET /support/tickets/:id`, `POST /support/tickets/:id/messages`, `POST /support/tickets/:id/resolve`, `POST /support/tickets/attachments` | support_tickets, support_ticket_messages | caller JWT; own tickets, desk sees all | ✅ Local contract test |
| Guest links / feedback | `GET /guest/:token`, `GET /guest/:token/data`, `POST /guest/:token/feedback`, `GET /guest-feedback` | guest_links, guest_feedback | public hashed token, safe fields only | ✅ Local contract test |
| Chat threads / archives | `GET /threads`, `GET/POST /threads/:id/messages`, `POST /threads/:id/media`, `POST /bookings/:id/chat/archive`, `GET /chat-archives`, `GET /chat-archives/download` | chat_threads, chat_messages, chat_archives | caller JWT; own threads and archives | ✅ Local contract test |
| Promos / rate card / places / home | `GET /promos`, `GET /rate-card/card`, `POST /places/autocomplete`, `GET /places/:placeId`, `GET /home`, `GET /health` | promo_codes, rate_card, places proxy | public; places proxy off without a Google key | ✅ Local contract test |
| Cleaner requests / guest link / DPO | `POST/DELETE /bookings/:id/cleaner-request`, `POST /bookings/:id/guest-link`, `POST /payments/dpo/push`, `GET /payments/dpo/return/:intent`, `GET /payments/dpo/back/:intent` | cleaner_requests, guest_links, payment_intents | caller JWT; owner or desk | ✅ Local contract test |

**Readings (refreshed 2026-12-19):** every registered route family has a client module under `client-app/src/lib/api/`; the route map now matches the 93 registrations. Automated contract/RLS coverage lives in `backend/tests/*.test.mjs` (`cd backend && npm test`: 123 tests, 110 pass, 3 fail, 10 skipped on 2026-12-19).

### 11.4 Session log

> **Edit required: Enhance.** Append a dated record after each implementation session, including files changed, tests run, outcomes and blockers.


| Date | Session / change | Progress movement | Evidence / notes |
|---|---|---|---|
| 2026-11-24 | Architecture and repository baseline reviewed | Baseline established for this plan | Separate current architecture upload: 20/25 decisions; repository progress and checklists inspected |
| 2026-11-24 | Client catalogue cutover + availability route (local) | D1/B1 moved forward; availability route added | `backend/supabase/functions/api/index.ts` gained `GET /availability` (public, 07:00–16:00 grid, 3-hour same-day lead, technician windows/overrides/booked-time subtraction). Client added `useService`/`useServiceCategories` and API-backed reads in Services/Home/service landing/booking steps with bundled fallback. `client-app`: `tsc --noEmit`, `eslint`, `jest --runInBand` (15 suites/112 tests), `check:style` pass. Local smoke: `/availability` returns slots for future date, Sunday/past empty, bad date/missing service 400. Docs updated: `gabfix-eco-progress.md`, `client-app/Phase_2_Unified_Implementation_Checklist.md`. No device/staging verification; booking creation does not yet enforce availability; seeded booking subtraction still needs explicit verification. |
| 2026-11-24 | Next-session plan created (this session) | Planning only; no implementation evidence | Plan recorded in §13 and communicated in session response. Aligned to Workstreams B/D/E/F and §9 dependencies; authoritative precedence retained per §0/§14. |
| 2026-11-25 (form-builder session) | Admin booking-form builder + version history; audit-log FK fix; quotes/support/notifications contract tests | D2 ⬜→🟨, D1 evidence, B3 coverage | New admin `Booking forms` page (`admin-web/src/pages/Forms.tsx`, `components/FormBuilder.tsx`, `lib/forms.ts`): category/service list with live version chips, editor for heading/media rules/sections/fields, all nine field types, reorder, required toggle, option minutes + quote flag, conditional `showIf` rules, `validateSchema` gate and a disabled mobile preview. Publishing retires the current row and inserts `version + 1` (restore does the same from history). Verified through the local REST/API path as `admin@gabfix.ug`: v2 insert 201 while v1 retired, `GET /services/home-clean/form` served v2, then v1 restored — no in-browser click-through. Migration `20261125160000_audit_log_actor_null.sql` drops the `audit_log.actor_id` FK so profile/account deletion is no longer blocked by append-only audit rows (`on delete set null` cannot work because the cascade is an UPDATE). Contract suite grew to 12 tests: support (one conversation per customer D13, empty message 400, cross-customer thread isolation), quotes (customer + desk read, other customer does not), notifications (owner read/mark-read, another customer's mark-read changes nothing); fixtures cleaned, `db reset` clean through 14 migrations, admin-web `tsc -b` and `vite build` pass. No device/browser verification, no SMS delivery. |
| 2026-11-25 (later session) | Client media cutover, auth routes, automated contract/RLS tests, P1 form negotiation | B1/B2/B3/D1/P1/W3/W10 moved forward locally | Client `media-upload.ts` now consumes `POST /bookings` upload targets (cache per booking), PUTs to the signed URL, calls `/complete`, and refreshes an expired/failed link via `/media/:id/refresh`; `review.tsx` remembers targets; `tsc --noEmit` pass. New Hono auth batch: `/auth/login` (email or 07 phone), `/auth/register` (phone-first `<phone>@phone.gabfix.ug`), `/auth/otp/request` + `/auth/otp/verify` (migration `20261125140000_auth_otp.sql`, `phone_otp_codes`, SHA-256 peppered hash, 10 min, 5 tries, 60 s throttle; local stack echoes `debugCode` because no SMS provider, D12), `/auth/refresh`. New `GET /services/:slug/form` (service-level definition, else category) and `POST /bookings` now honours `form.definitionId`, rejecting a non-current id with 409 `form_version_stale` and snapshotting the negotiated definition. Client `src/lib/api/forms.ts` caches the definition per service for 24 h, `scope.tsx` registers the server schema and records `formDefinitionId`, `createBooking` sends it. `db reset` clean through 13 migrations. Automated `backend/tests/api-contract.test.mjs` (node:test, `cd backend && npm test`): 9/9 pass covering auth login/register/OTP/refresh, media validation, signed upload→complete→refresh(409)→delete, cross-customer RLS, receipts RLS and form negotiation; fixtures cleaned. Client connectivity: dev builds now rewrite loopback API URLs to the Expo dev host and the network error names the failing URL; `.env.example` added. No device/staging verification, no SMS delivery. |
| 2026-11-25 | Booking media contract + receipts desk-issue RLS fix | B1/B2/B3/D1/W3/W6 moved forward locally | Added `20261125120000_booking_media.sql` (`booking_media` table + RLS + audit trigger; receipts desk-issue policy now allows desk to issue to the booking's customer). Hono `api` gained `POST /bookings/:id/media/targets`, `/complete`, `/refresh`, `DELETE /bookings/:id/media/:mediaId`; `POST /bookings` returns `uploads` for supplied media and rejects >10 items, >25 MB, >30 s video, unsupported mime. Storage origin override `STORAGE_PUBLIC_URL` (local `kong:8000` rewritten to `127.0.0.1:54321`). `db reset` clean through the new migration. Smoke: upload PUT 200 → complete 200 uploaded → refresh 409 → delete 200; 11 items/oversized video/long video/bad mime 400; receipts desk 201, customer 403, wrong `issued_to` 403. Types regenerated for `admin-web`/`erp-app`; admin `queries.ts` null-booking-id guard added; both `tsc --noEmit` pass. Smoke rows/objects/receipts cleaned. No device/staging verification. |
| 2026-11-24 | Availability subtraction verified; booking create hardened; form definitions seeded/validated | B1/B3/D1/E1 moved forward locally | Verified `GET /availability` subtraction with temporary assigned booking (10:00–12:00 Kampala blocked 09:00/10:00/11:00, surrounding slots free; temp rows cleaned). Added server-side `POST /bookings` lead-time/capacity checks after idempotency replay lookup (`availableTechnicianCount`, Kampala-aware `LEAD_HOURS=3`); smoke: 201 for free slot, 201 replay same idempotency key/booking id, 409 for under-3-hour lead, 409 for occupied slot, 201 for different free slot; temp bookings cleaned. Seeded 7 category `service_form_definitions` from client schemas via `seed.sql`/`db reset`; booking create now validates answers against stored current definition and writes server-selected snapshot; smoke: unknown field 400, missing required 400, valid booking 201 with `booking_form_snapshots` row, temp booking/idempotency keys cleaned. Client schedule already wired to live availability (inspection only). Focused check: `client-app` `npx tsc --noEmit` pass. No device/staging verification. |
| 2026-11-25 (catalogue session) | Admin catalogue CRUD + category-hiding enforcement | D3 added (🟨), D1 evidence, W2 admin/backend lines | New `admin-web/src/pages/Catalogue.tsx` and `lib/catalogue.ts`: category tree with parent nesting, display order, collapse and per-category service counts; services table with search and live/hidden filters; category and service editors (name, slug, description, image, parent, pricing mode segmented control, price/hourly rate, duration, required skill, popular rank, tag, active toggle); image upload to the public `service-icons` bucket through the existing `manage_catalogue` storage policy. Deactivation is the only removal path. `GET /catalogue` now also drops services whose category is inactive, `/services/:slug` and `/services/:slug/form` return 404 for them, and `POST /bookings` rejects a booking that includes one. Verified: `admin-web` `tsc -b` and `vite build` pass; `backend` suite 12/12; category create/update → service create/update → public catalogue visibility → cleanup driven through REST as `admin@gabfix.ug`; `service-icons` upload/public read/delete 200; hiding `outdoor` removed its 2 services from `/catalogue` and 404'd `/services/pavers-laying`, then restored. No in-browser click-through of the new page. |
| 2026-11-25 (evidence, addenda, desk fixes) | Inspection video + addenda, crew column, cash-handover and assignment fixes | F3, E3, G2 | Inspection evidence now covers video (`inspection-evidence.tsx` is the renamed photos card with a library video pill capped at 90 s; `inspection-media.ts` picks the extension/mime, `kind='video'` reaches the desk, and the quote report plays it inline). Submitted reports stay locked: `inspection_addenda` is read into the queue, the quote modal shows the history and a composer for admin/operations, and the ERP report renders a "From the desk" card. The Bookings table now lists the full crew (lead plus helpers) and the active inspection's state, so dispatch results are visible without opening a quote. Two defects found while testing: the desk's remittance insert was refused by the `handovers insert` policy (now `confirm_cash_handover`, capability-checked, verified admin-ok/technician-refused through the UI and REST) and `assign_technician` collided with the `(booking, technician)` unique key and one-lead index (now idempotent, verified repeat, lead swap and revival through the console and RPC). Verified in headless Chrome: ERP report shows `1 photo · 1 video` with a video tile and the desk addendum; console shows `+ Moses Electric` and `Inspection report in · 04 Dec`; addendum toast; cash row `Settled / Remitted`. `admin-web` `tsc -b` passes and `erp-app` `tsc --noEmit` passes. No native pass for the pickers; dispute resolution still open. |
| 2026-11-25 (inspection evidence + dispatch) | Inspection photos and measurements, dispatch from the approvals dialog | F3 evidence; E3 evidence | `erp-app/src/lib/inspection-photos.ts` + `components/inspection-photos.tsx` upload camera/library photos to the private `inspection-media` bucket at `<inspection_id>/<file>`, write `inspection_media` rows (`kind='photo'`, `caption`, `uploaded_by`) and render signed-URL thumbnails; a failed row insert removes the uploaded object again. The capture screen also collects measurements (floor area, rooms, ceiling height) and submits them as label→value instead of `{}`, and renders the saved values when the report is read-only. The admin quote report now shows the photos as clickable thumbnails (`lib/quotes.ts` signs them in the same pass as the queue). `Approvals.tsx` gained an optional technician picker in the confirm dialog that calls `assign_technician` after `confirm_booking`, with a separate message if only the assignment fails. Verified in headless Chrome: the ERP capture screen shows the Photos card and measurement fields, a report submitted with 68 m² / 4 rooms / 2.8 m stored exactly that, the desk modal rendered the checklist chips, the measures and the photo, and confirming GBX-APV1 with Daniel Cleaner produced `confirmed` + a `lead`/`assigned` `job_assignments` row. `admin-web` `tsc -b` + `vite build` and `erp-app` `tsc --noEmit` pass; fixtures, probe rows and the probe object were deleted. No native pass, so the camera/library picker itself was not clicked. |
| 2026-11-25 (approvals + inspection capture) | Manager approvals queue, ERP inspection capture, pricing-change warning; booking-address 403 and ERP sign-in fixes | E3 ⬜→🟨, F3 ⬜→🟨, E2 evidence, D3 evidence | `admin-web/src/pages/Approvals.tsx` + `lib/approvals.ts` (KPIs, two queues, one decision modal) and three new security-definer RPCs in `20261125180000_desk_decisions.sql`: `confirm_booking`, `cancel_booking`, `decide_cancellation_request`, `submit_inspection`; `20261125181000_inspection_brief.sql` adds the inspector-scoped reads `my_inspections()` and `inspection_detail(uuid)` instead of widening `can_view_booking`. ERP gained `inspections/` (list + capture) and a home card; the desk's quote modal now shows a submitted report read-only (the overwriting editor is deleted). Catalogue warns before a pricing-mode change and saves only through `Save anyway`. Browser-verified in headless Chrome: Approvals (confirm, cancel with reason, approve and decline a cancellation request → statuses, `cancel_reason`, request decisions and three history rows), the pricing warning (`Save anyway` persists, Cancel leaves fixed/85,000), the read-only report, and the ERP web build as `tech1@gabfix.ug` (inspections list → capture → submit with an issue flag, 4 h/2 cleaners, quote → `inspected`; complete job on GBX-DUE1 → `completed`). Two user-reported defects found and fixed: `POST /bookings` rejected every device-local address id (`home`, `ntinda`, `addr-…`) with 403 and the client hid the server message, so booking failed with “You don't have access to that.” — the API now accepts an owned `addresses` row or saves what the customer typed (reusing an identical one), and `lib/api/client.ts` surfaces `error.message`/`error.code`; the ERP sign-in no longer disables its fields while a request is in flight, times out after 20 s with a message, and has a show/hide password toggle, and completing a job now confirms and returns to the job list. Checks: `admin-web` `tsc -b` + `vite build`, `erp-app` and `client-app` `tsc --noEmit`, one web export of the ERP app. No native device pass, no SMS/payments. |
| 2026-11-25 (console browser pass + realtime defect) | Costs and Support driven in headless Chrome; live updates fixed | I1/G3 browser-verified; realtime bug fixed | Headless Chrome as `admin@gabfix.ug` against the dev server: the live pill renders `live-pill live-live :: Live`; **Job costs** shows the four KPIs, the decision queue and the margin/commission table, picked up a cost inserted from another session through realtime (~3 s, no Reload), opened the approve modal and approved it (the DB row moved to `approved`); **Support** listed the probe thread with the unread count, opened the thread and inserted a reply from the composer (`support_messages` gained “probe reply from the desk”, thread moved to `waiting_on_customer`); **Quotes & inspections** renders with the desk's Mark accepted/declined buttons gone. One real defect found and fixed: `lib/live.ts` now uses a unique channel topic per subscription — the fixed topic `console-operations` could be handed back by `supabase.channel()` while the previous channel was still leaving (React 19 double-mounts effects in dev), which yields `SUBSCRIBED` with no events at all, i.e. a pill reading “Live” that never updates. After the fix an in-page channel and the app's own subscription both received `INSERT` events. `admin-web` `tsc -b` + `vite build` pass; probe cost rows, probe conversation and the temporary scripts/profile were removed. |
| 2026-11-25 (customer decides on quotes) | Quote accept/decline moved to the customer; accepted quotes become confirmed bookings; one Requests list | E2 advanced; desk-side decision removed | New `POST /quotes/:id/respond` in `backend/supabase/functions/api/index.ts` (customer-only and ownership-checked, calls the admin client because `quotes update manager` stays staff-only): accept/decline, with accept writing `responded_at`, copying `quoted_amount` into `bookings.total_price`, moving `requested`/`awaiting_confirmation` → `confirmed` and inserting the `booking_status_history` row; idempotent replay, 409 for a quote that is not `quoted`, 404 for another customer's quote. `GET /quotes` enrichment extended with `bookingTotal`, `bookingAddress`, `serviceSlug` so an accepted order can be rebuilt locally. Client `lib/api/quotes.ts` gained `respondToQuote`; `components/booking/server-quote-card.tsx` shows Accept/Decline on `quoted` and adds the accepted order to Upcoming; `store/quotes.ts` graduates accepted quotes into local upcoming bookings on sync; `app/(tabs)/bookings.tsx` renders server + legacy requests in one newest-first list and hides accepted ones. `admin-web/src/pages/Quotes.tsx` lost the desk's Mark accepted/declined buttons and the `recordQuoteResponse` import, so the console only reports the customer's answer. Checks: `client-app` `tsc --noEmit` clean, `jest` 15 suites / 112 tests pass; `admin-web` `tsc -b` and `vite build` pass. API verified as `customer@gabfix.ug` (accept → accepted/confirmed/95,000 + history, replay 200, decline-after-accept 409, unknown 404, bad action 400); probe booking and quote deleted. Not clicked through in the app or browser. |
| 2026-11-25 (quote pipeline, costs, support, realtime) | Server-backed quote requests; job costs/commission; support inbox; live console; mock assignment off; catalogue refresh | E2/G3/I1/B1 advanced; D6 client behaviour fixed | Migrations (applied with `psql -f`): `20261125200000_quote_request_pipeline.sql` (trigger on `bookings` insert → `quotes` row `requested` with `requested_by`, plus backfill), `20261125201000_job_costs_commission.sql` (`cost_status`, cost decision columns, `commission_rate`, `approve_job_costs`, `add_job_cost`, `decide_job_cost`, `job_cost_overview`), `20261125202000_realtime_publication.sql` (12 operational tables in `supabase_realtime`, `replica identity full`), `20261125203000_job_cost_lines.sql` (per-line cost history). Client: `lib/api/quotes.ts` (`fetchMyQuotes`, `submitQuoteRequest`), `store/quotes.ts` server list + `syncQuoteRequests`, `components/booking/server-quote-card.tsx`, Bookings → Requests merges desk state, `quote/[slug]` submits to the server (device fallback only when no API is configured), `confirmed.tsx` no longer files a quote request under Upcoming, `config/mock.ts` assignment/completion switches **off** (the client no longer invents crews or completions the desk never sees), and `useServices`/`useServiceCategories` now re-read on focus so a category or service added in the console appears without an app restart. Console: `lib/live.ts` + topbar live pill (Postgres changes → debounced reload; `QuotesPage`/`ApprovalsPage`/`SupportPage`/`CostsPage` take `refreshKey`), `pages/Costs.tsx` + `lib/costs.ts`, `pages/Support.tsx` + `lib/support.ts`, `support`/`costs` added to `PageId`, sidebar, titles, topbar labels and `canViewPage` (support role sees Support), new `messages` icon, CSS for the pill, inbox and inline cost form. Checks: `client-app` `tsc --noEmit` and `jest` 15 suites / 112 tests pass (assignment suite now enables the simulation explicitly; the stale `client.ts` network-message assertion corrected); `admin-web` `tsc -b` + `vite build` pass; types regenerated from the local stack. Verified through the same RLS/RPC surface the pages use as `admin@gabfix.ug`: `/quotes` returns reference/service/slot, cost add → overview → approve → history, support queue → thread → reply → status, and two realtime-shaped defects fixed (`max(uuid)` in `job_cost_overview`, text→`cost_status` cast in `decide_job_cost`). No in-browser click-through of the new pages, no device pass; pending quotes still need the desk to open Quotes & inspections. |
| 2026-11-25 (quotes + browser pass) | Admin quotes/inspections queue; catalogue browser verification; modal portal fix; category drag reorder | E2 evidence; D3 browser-verified; Admin Web checklist item | New `admin-web/src/pages/Quotes.tsx` + `lib/quotes.ts`: KPIs (awaiting price, with the customer, inspections to book, accepted), open/quoted/closed filters and search over live `quotes` joined with bookings, customers, addresses and `booking_items`, detail modal that sends a priced quote (amount, coverage, expiry, `prepared_by`, `quoted_at`, status `quoted`), requests an inspection (`required` + note), schedules it (`scheduled` + inspector + `datetime`), saves submitted-inspector notes and records phone accept/decline. Writes rely on the existing manager/admin RLS; support stays read-only. Catalogue page driven in headless Chrome as `admin@gabfix.ug`: created a category, created a service in it, toggled visibility, filtered by search, and dragged “Building and finishing” above “Upholstery and carpets” (DB `display_order` 10–70 changed and the tree re-rendered; restored afterwards). Two defects found and fixed: the shared `Modal` now uses `createPortal(..., document.body)` because `.page` carries an animation transform that made the fixed backdrop page-sized and pushed tall editors off-screen; `.price-cell` no longer wraps “UGX 45,000/hr”. Verified `admin-web` `tsc -b` and `vite build`; quote flow end-to-end in the browser (180,000 sent → inspection requested → scheduled) with no console/HTTP errors; all quote, inspection and temporary booking-item fixtures deleted. No device/staging verification. |
| 2026-11-26 (assignment refresh + custom part-payment) | Dispatch's cleaner reaches an already-open client booking; post-confirmation payments accept a typed amount | B1 evidence, E5 refined | `GBX-6D117E` (Prhyme Manuel, `confirmed`) has a `job_assignments` row for `Moses Electric` as `lead`/`assigned`; `GET /bookings` as that customer returns the crew and RLS exposes the assignment plus its `technician_profiles` row (the nested `profiles` embed stays hidden by `profiles read own or desk`, so the API falls back to `display_name`). The client only refreshed assignments on the Bookings tab, so a booking detail opened afterwards stayed stale; `client-app/src/app/booking/[id].tsx` now calls `syncBookingAssignments()` on mount. `PaymentMethodSheet` gained optional `editableAmount`/`maxAmount`: the customer types any amount from UGX 1 up to the balance due, defaulting to the 30 % deposit or the full balance, and `BalancePaymentSelection` carries the chosen amount. A full amount routes to `kind=balance`; a part-payment routes to `kind=deposit` and is recorded as `depositPayment`. `client-app` `tsc --noEmit` clean; pricing + wallet tests 22/22 pass. Not clicked through in a browser or on a device. |
| 2026-11-26 (app payments reach the ledger) | In-app checkout, deposit and balance payments are recorded server-side instead of only on the phone | E5 gap closed; B1 evidence | Found that no in-app payment was ever registered: `payBookingDeposit`/`payBookingBalance` only wrote AsyncStorage, the API had no payments route, and `admin-web` reads the real `payments` table — `GBX-6D117E` showed 0 payment rows after a deposit was paid in the app. New `POST /bookings/:id/payments` in `backend/supabase/functions/api/index.ts` resolves the booking by reference or UUID, re-checks the caller owns it (desk roles allowed), sums existing paid rows, rejects over-balance (400) and already-settled (409), maps digital methods to the `app` enum with `provider` keeping the exact method, honours `Idempotency-Key`, and writes with the service role because `payments insert` RLS excludes customers. Client `recordBookingPayment` in `lib/api/bookings.ts`; `app/payment/[id].tsx` now treats a checkout, deposit or balance payment as settled only after the row is recorded, and shows the failed state (booking hold / unchanged balance) otherwise. Verified against the local stack: 201 + one `payments` row, replay of the same key returns the same row and does not duplicate, 999,999 against a 70,000 balance → 400, probe booking deleted. `client-app` `tsc --noEmit` clean, pricing + wallet 22/22. Not clicked through in the app; payments made before this change remain local-only. |
| 2026-11-26 (payment ledger method + duplicate accounts) | The desk can tell how an in-app payment was made; signing up cannot quietly create a second profile for a number that already has one | B1 evidence, E5 refined | Drove the balance flow end to end in the Expo web build (headless Chrome, real `customer@gabfix.ug` session, seeded `GBX-DUE1`): booking detail → "Pay balance" → Visa card → approval, ending on “Balance paid. Receipt available.” with a real `payments` row (`20,000`, `app`, `visa_card`) and the booking settled at 90,000. That exposed a defect: the route wrote `key:<Idempotency-Key>` into `payments.provider`, and `admin-web` maps methods by regex on `provider`, so every in-app payment showed as “MTN MoMo”. `provider` now keeps the exact method and the retry key moves to `provider_reference` (replay lookup matches that column); verified with a probe booking — new row `provider = visa_card`, replay with the same key returned the same payment id — probe booking and payment deleted. Separately, `POST /auth/register` now rejects a number that already belongs to an active profile (409 `account_exists`, before `admin.auth.admin.createUser`), so a duplicate attempt no longer leaves an Auth user with no profile behind a generic 400. The schema already forced `07XXXXXXXX` (`profiles_phone_format`) and `UNIQUE (phone)`, so this guard is about the error and the orphan user, not a new constraint; the same person registering a *different* number and email stays undetectable until phone/email verification is enforced (D12). Backend 12/12 tests, `client-app` `tsc --noEmit` clean, no device pass. The pre-fix deposit on `GBX-6D117E` remains local-only. |
| 2026-11-26 | ERP release crash fix; quote expiry + push; accepted quote visibility and deposit payment | J1 ⬜→🟨, B1 evidence, E5 completed, ERP crash blocker removed | `erp-app/src/lib/env.ts` now reads `window.location` only on web (release build crashed with `Cannot read property 'hostname' of undefined`); `20261125204000_quote_expiry_and_push.sql` expires stale quotes every 15 min via `pg_cron` and notifies/pushes on quote send (verified: notification rows, expiry 1, `pg_net` 200 to Expo). API `GET /bookings`/`GET /quotes` enrich with assigned crew; client `syncBookingAssignments()` mirrors dispatch's cleaner into the saved booking and the booking detail shows the name. Booking detail's stub "Pay balance" now opens the real method sheet → `/payment/[id]` with deposit (30% floor) or full balance, writing `depositPayment`/`balancePayment`; wallet ledger shows the deposit row. Verified in the Expo web build: accepted a probe quote (booking `confirmed`, local booking had Daniel Cleaner), paid a UGX 75,000 deposit (paid 75,000, balance 175,000) and the ERP home query returns the confirmed booking for Daniel. Probe rows removed; client 112 tests, backend 12 tests, client/ERP `tsc` pass. No device build. |
| 2026-11-26 (admin deploy + duplicate accounts) | The `admin-web` production build stops depending on the mobile app's Expo tsconfig; the duplicate customer accounts become one | deployment unblocked; D12 evidence | Vercel failed the `admin-web` build with `failed to resolve "extends":"expo/tsconfig.base" in client-app/tsconfig.json`: esbuild walks up from each transformed file for a `tsconfig.json`, and the shared catalogue/rate-card sources sit under `client-app`, whose tsconfig extends the Expo base — a package present locally but not in the admin-only install. `admin-web/vite.config.ts` now sets `esbuild.tsconfigRaw` explicitly (target, `useDefineForClassFields`, `jsx: automatic`, `isolatedModules`), which stops esbuild reading any tsconfig; `npm run build` passes both normally and with `expo/tsconfig.base` renamed away, matching the deploy environment. Separately the two duplicate profiles were merged into `d9d7dc80…` (`prhymemanuel@gmail.com`), whose phone is now `0779740511`: 2 bookings, 2 addresses, 2 quotes and 2 idempotency keys moved across, the older Auth users (`manuelbagoole@`, `manuel_bagoole@`) and their profiles deleted, leaving one active profile for that person. `POST /bookings/:id/payments` re-checked afterwards with a probe booking (201, one row, `provider` = method, correct balance; probe rows deleted). `GBX-988A7A` still read 630,000 only in the app at that point: its 270,000 deposit predated the ledger route and had no `payments` row. |
| 2026-11-26 (ledger backfill + payment kind) | Both confirmed bookings settle in the desk ledger, and a partial balance payment is no longer labelled a deposit | money reconciliation; §10 payments | The two bookings had no `payments` rows at all, so the admin dashboard read `GBX-988A7A` as 900,000 outstanding while the app showed 630,000. Backfilled `GBX-988A7A` with a 270,000 MTN deposit and `GBX-6D117E` with a 750,000 Airtel payment (both `method = app`, exact provider in `provider`, `recorded_by` the customer, `provider_reference` a `backfill-2026-11-26-*` key); the ledger now reads 270,000 paid / 630,000 balance and 750,000 paid / settled. Separately the desk labelled any row smaller than the booking total "Deposit", which mislabels a part-payment of the balance. Migration `20261126120000_payment_kind.sql` adds a nullable `payments.kind` (`deposit` | `balance`); `POST /bookings/:id/payments` stores the kind the client already sends (and echoes it on an idempotent replay), and `admin-web` prefers the column, falling back to the amount comparison only for rows written before it. Verified with probe booking `GBX-KINDT` (100,000): a 30,000 deposit and a 30,000 balance payment stored `deposit` and `balance`; probe rows deleted. `admin-web` build passes; both generated `database.types.ts` files gained the column. `20261126130000_backfill_ledger_payments.sql` carries the two rows into any environment, keyed on the booking reference and skipping bookings that already have the backfill row (re-run locally: `INSERT 0 0`). |
| 2026-11-26 (instalments in the booking payment field) | The desk can see what was actually collected on a booking, instalment by instalment, and the total; the Payments KPIs reflect the ledger instead of fixed text | §10 payments; B1 evidence | `admin-web` `Booking.installments` is built in `loadConsoleData` from that booking's `paid` payment rows (oldest first) with kind, method, amount and date, so the Bookings payment cell lists every instalment and closes with a “Paid in total” line equal to `Booking.paid`; the CSV export gained an Installments column. The Payments page's deposit, outstanding-balance and refund cards now sum real rows (`UGX 8.42m / 68 transactions` was hardcoded), and retrying a failed payment keeps its instalment role instead of forcing “Deposit”. `npx tsc --noEmit` and `npm run build` pass. The Total field now carries its labels in the header — “Total”, a rule, then “Balance” in red — while each row shows the total amount, the same rule, and the balance in red a step smaller below it; “Paid in total” is green. A Payments button per booking opens a payment-history dialog (`BookingPaymentsDialog`) listing every row including failed and refunded attempts, with Total/Paid/Balance and a per-payment receipt CSV. The Overview revenue chart now scales to the collected money (nice 1/2/2.5/5 axis steps) instead of a fixed 7m axis, and its aria-label follows the data. Checked in the running dev build (headless Chrome, owner sign-in): 9 booking rows, `GBX-988A7A` reads Total 900,000 / Balance 630,000 / Paid in total 270,000, dialog and receipt button render, Payments KPIs read UGX 1.2m / 1.1m / 0 from the ledger, chart axes read 0–3m with peak 1.7m. |
| 2026-11-26 (wallet Pay balance accepts a typed amount) | A customer can pay part of a booking's balance from Payments and wallet, exactly as on the booking detail | E5 refined | The Balance due card's per-booking **Pay** opened `PaymentMethodSheet` with the full balance fixed, while the booking detail's Pay balance drawer already let the customer type an amount. `client-app/src/app/profile/payments.tsx` now passes `editableAmount` / `maxAmount` for a booking (the late-fee account balance stays whole, because `settleLateFees` clears the fees), and `onContinue` sends `selection.amount` instead of the balance the drawer opened with: a full amount routes to `kind=balance`, anything smaller to `kind=deposit` so the ledger records a part-payment. The processing screen gained `from=payments`, so a part-payment started here is titled “Pay balance”, returns to Payments with the paid banner and reopens the drawer on a failure instead of jumping to the booking. Verified in the Expo web build (headless Chrome, seeded local booking with UGX 90,000 due): the drawer showed an “Amount to pay” field prefilled 90,000 with “Balance due UGX 90,000”, typing 40,000 carried through the number step (“UGX 40,000 due”) to the processing screen (“We sent a prompt … for UGX 40,000”, title “Pay balance”), and backing out left the balance at 90,000. `tsc --noEmit` clean; the probe booking and the temporary scripts were removed. No device pass. |
| 2026-11-26 (clickable booking rows) | The desk can see a whole booking and assign its cleaner from one place, and the table stops competing for width | D3 evidence | Every row on `admin-web`'s Bookings table is now clickable (mouse, or Enter/Space with the row focused) and opens `components/BookingDetailsDialog.tsx`: customer and phone, service and hours, date/time, status and payment chips, inspection state, Total/Paid/Balance, the instalment list, the customer's job scope and media, and the crew currently on the job. The same dialog carries the cleaner picker (Available/Unavailable, current cleaner preselected) with an Assign/Reassign button that stays disabled until a different cleaner is chosen, and a Payments button that hands over to the existing payment-history dialog. The per-row Payments/Assign buttons and the empty Actions column are gone, freeing the table's width. Checked in the running dev build (headless Chrome, owner sign-in): all 9 rows clickable, no row actions left, clicking `GBX-988A7A` opened its dialog (900,000 / 540,000 / 360,000 with three deposits and Job scope), the Assign button read disabled until a picker change, and Payments opened the receipt dialog. `tsc --noEmit` and `npm run build` pass. |
| 2026-11-26 (cleaner's cash reaches the customer dashboard) | Cash the customer hands the cleaner in person shows on the customer's own dashboard and wallet as money received, without the customer re-entering it | §10 payments; E5; B1 evidence | The ERP's “Record cash” wrote a `cash` `payments` row that only the desk could see: `GET /bookings` carried status and crew but no money, and the customer's wallet was built only from the device's local `paid`/`depositPayment`/`balancePayment`, so a completed job still showed its full balance due. `GET /bookings` now totals the caller's settled payments with the service role (customers cannot read `payments` under RLS) over the ids the caller already passed RLS for, returning `paidTotal`, `cashPaid` and `cashPaidAt`. `syncBookingsFromServer()` mirrors them: paid only ever rises, `balance` is re-derived from the local total, and a `cashPayment { amount, atISO }` is stored from the cleaner's own timestamp. The wallet renders that as `Cash · <service>` with “Cash · confirmed by cleaner”, the Home tab now syncs on focus so the balance-due card is current on the dashboard, and the old shortcut that marked every locally-cash booking confirmed was removed. Verified in the Expo web build as a signed-in customer: seeded `GBX-DONE` (45,000 total, 0 paid) and `GBX-DUE1` (90,000 total, 20,000 paid), opened Home, then Payments: both bookings read paid in full with 0 due, the wallet showed a confirmed 45,000 cash row and a confirmed 70,000 cash row plus the 20,000 digital residual, and those amounts match the local `payments` table. Jest 16/16 across the wallet and sync suites, `tsc --noEmit` clean, backend contract suite 12/12. No device pass. |
| 2026-11-26 (service image upload) | The desk can upload a service image from the catalogue instead of only a category image | D3 evidence; catalogue CRUD | In `admin-web/src/pages/Catalogue.tsx` the service editor rendered the **Upload image** button wired to `fileInput.current?.click()`, but the only `<input type="file">` in the tree belonged to the category editor, so the button did nothing (the rendered `.image-field-actions` for a service held just the button). The service editor now has its own hidden input with the same accept list, re-upload and reset behaviour. Checked in the running dev build with headless Chrome: the editor exposes one file input, choosing a PNG uploaded it to `service-icons` (`service/ac-blowing-<timestamp>.png`) and the preview rendered from the public bucket URL with the Remove action present; the probe object was deleted afterwards. `npm run build` passes. |
| 2026-11-26 (cleaner completion reaches the customer) | A job the cleaner finishes in the ERP leaves the customer's Upcoming tab without anyone pressing anything | B1 evidence, F1 | The client only mirrored dispatch's cleaner from `GET /bookings`; the server's booking status never reached the device, so completing a job in the ERP left the customer's copy `upcoming` until the mock completion switch fired. `syncBookingAssignments()` is now `syncBookingsFromServer()` in `client-app/src/store/bookings.ts`: it keeps the assignment sync and, for any matched server booking with `status = 'completed'`, routes the local `upcoming` booking through the existing `completeBooking()` path, so it moves to Completed with `completedAtISO`, the rating prompt and the recurring-plan seeding. The Bookings tab re-pulls on focus (`useFocusEffect`) instead of only on mount, and pull-to-refresh and the booking detail still sync. New `src/store/__tests__/sync-from-server.test.ts` mocks `fetchMyBookings` and covers: completed in the ERP → local completed (+ crew still applied), confirmed → still upcoming, an existing completion left untouched, and an unreachable API keeping the local copy. `tsc --noEmit` clean; 4/4 new tests pass. Not clicked through in the browser or on a device. |
| 2026-11-26 (password reveal + local sign-up) | Staff can check a typed password before signing in, and a customer can create an account again without an SMS provider | D3; B1 evidence; D12 | `admin-web`'s sign-in password field gained an eye / eye-off toggle (`components/Login.tsx` with new `eye`/`eyeOff` paths in `components/Icon.tsx` and `.password-field` / `.password-toggle` in `styles.css`), flipping the input type and exposing `aria-pressed` plus a Show/Hide password label. Customer sign-up was blocked because `client-app/.env.local` pointed at the deployed project, and only the local stack echoes the OTP `debugCode` (no SMS provider yet, D12); the file is back on `http://127.0.0.1:54321/functions/v1/api`, and `app/otp.tsx` now keeps the development code in state so **Resend code** refreshes the hint. Verified against the local stack: register returned 201, `POST /auth/otp/request` returned a 6-digit `debugCode`, `POST /auth/otp/verify` with it returned a session; the probe user and OTP rows were then deleted. `client-app` `tsc --noEmit` clean, `admin-web` `npm run build` passes, and the toggle's eye icon was screenshotted on the built login page (not clicked). Checked the linked production project as well: `supabase migration list --linked` reports all 25 migrations, including `20261126120000_payment_kind.sql` and `20261126130000_backfill_ledger_payments.sql`, already applied; the API function and `admin-web` were not redeployed. |
| 2026-11-26 (admin console theme) | The theme in `gabfix-admin-ui-optimization-plan.md` is applied across `admin-web`: token layer, 248/64px shell, 1440px frame, hero + overlapping KPI band on the five dashboard pages, drawers, split-screen sign-in and a sub-1024px notice | D3 evidence; admin UI matches the client theme | New `src/styles/tokens.css` (palette, type, spacing, radius, shadow, size, motion and z-index tokens plus legacy aliases) and `src/styles/theme.css` (shell, page frame, heroes, buttons/inputs/chips/KPI/table rhythm, drawer + confirm dialog, identity menu, sign-in split screen, ≤1279px rail, <1024px notice), imported around the mechanically tokenised `styles.css` (local `:root` palette removed, every font-size lifted to a 12px floor, radii snapped to 12/14/16/20, ~45 raw hex literals replaced). Shell and components: `PageHeader variant="hero"`, new `Drawer` (portal, Esc + Tab trap, panel focus) now used by the booking detail, payment history and assign-cleaner flows, a real cash badge and realtime status in the sidebar, a real identity menu with sign-out in the topbar, Settings showing the signed-in user, the Overview hero restructured so its KPI row overlaps, and the sign-in page rebuilt as the split screen with seeded account shortcuts kept dev-only. `npm run build` passes. Headless Chrome against the local stack as `admin@gabfix.ug`: Overview, Bookings, Payments, Cash, Reports, Costs, Settings, Approvals, Quotes, Support, Customers, Cleaners, Catalogue, Services, Forms, Promos and the booking drawer reviewed at 1440, plus Overview at 1280/1024 and the <1024 notice at 900; the Bookings amount column was clipped and the table padding was tightened to fit. Login reviewed from a production preview. No device pass, no deploy. |
| 2026-11-26 (admin layout nits) | The sidebar's full nav list and the seven-column catalogue table both fit without clipping at the plan's frame widths | D3 evidence; admin UI | Two leftovers from the theme pass. Sidebar: the six nav groups overflowed a short window, so `.nav` now has a visible thin scrollbar, a bottom fade and tighter padding, plus a `@media (max-height: 1000px) and (min-width: 1024px)` block (40px items, `--space-3` gaps) — every group is reachable at 1440×900 and the list still reaches Reports at 1440×1000. Catalogue: the services table needs 770px, but the 248px sidebar plus the 288px rail left it 595px between 1280 and 1429, so it scrolled inside its card; that band only (`catalogue-page` scope) now stacks `.forms-layout`, puts the Categories card and the “Deactivate” note side by side, and caps the category list at five rows with the same bottom fade. Measured in headless Chrome: `.table-scroll` 918/918 at 1280, 1004/1004 at 1366, 1067/1067 at 1429, 760/760 at 1430, 770/770 at 1440 and 801/801 at 1279 (the ≤1279 icon rail), with document width equal to the viewport throughout; screenshots reviewed at 1280 and 1366. `npm run build` passes. No device pass, no deploy. |
| 2026-11-26 (admin UI improvement checklist) | The remaining admin UI work is written down with priorities and measured evidence | D3 follow-up | `gabfix-admin-ui-improvement-checklist.md` records the post-theme backlog in eight sections (table fitting, catalogue rail density, CSS architecture, accessibility, states, performance, consistency, verification) with P0/P1/P2 marks and done-when criteria. It is grounded in a headless-Chrome overflow audit of all 16 pages at 1024/1280/1440: the page frame never overflows, but `.table-scroll` clips on Bookings (1029/918 at 1280), Payments (1108/1078 at 1440), Overview's Live bookings (777/734 at 1440), Job costs (931/918 at 1280), Cash (875/854) and Customers (873/854) at 1024, and Catalogue (750/546) at 1024–1279. P0s: the Payments and Overview tables overflow at 1440, scrollable tables have no `tabindex` so keyboard users cannot reach their content, and there is no skip link. No application code changed. |
| 2026-11-26 (admin P0 tables + keyboard access) | The Payments and Overview tables fit at the design widths, and a keyboard user can reach a clipped table and skip the nav | D3 evidence; admin UI | Overview's seven-column live table (777px in a 734px card at 1440, 574 at 1280) now carries the visit time in the booking sub-line and, between 1280 and 1360, `.overview-layout` stacks with the action rail as a three-up row — 734/734 at 1440, 918/918 at 1280, 854/854 at 1024. Payments' transactions table (1108/1078 at 1440) folds the booking reference under the transaction id: 1078/1078 at 1440, 994 at 1280/1024 (still a listed P1). All 17 `.table-scroll` regions gained `role="region"`, their table's name and `tabIndex={0}` with a 2px green focus ring; `App.tsx` adds a `.skip-link` that focuses `main#main-content` with `preventDefault` so `location.hash` (the router) is unchanged. Verified in headless Chrome with `Emulation.setFocusEmulationEnabled`: skip link on-screen when focused (top 12px) and lands on `MAIN#main-content` with `#/bookings` unchanged, scroll region focus shows `2px solid rgb(17,142,69)`, no document overflow at 1024/1280/1440. `npm run build` passes. No device pass, no deploy. |
| 2026-11-26 (admin tables + Playwright, client native modules) | The desk table reads cleanly at every supported width and the client app survives a runtime without optional native modules | Admin UI; client bootstrap | Bookings no longer prints the payment method per instalment (it stays in the payments drawer). Table gutters tighten below 1440 (7px) and below 1100 (5px), headers and the UUID reference may wrap, so Bookings, Payments, Job costs, Cash, Customers and the catalogue all measure `scrollWidth === clientWidth` at 1440, 1280 and 1024 (1078, 918, 854). Catalogue rail stacks up to 1429px and truncates category rows to two lines. Zebra rows use new `--row-alt`/`--row-hover` tokens; the document and sidebar-nav scrollbars are hidden. A 5-test Playwright suite (`admin-web/tests`, `channel: 'chrome'`) covers sign-in, nav routing, scroll-region naming/focus, the 1440 fit and the skip link — all pass. Client: `src/lib/native-module.ts` lazily requires `expo-notifications`/`expo-crypto` and returns null when absent, so a missing native module no longer crashes the root layout; push and id generation degrade. `tsc --noEmit` clean; admin `npm run build` passes. No device pass, no deploy. |
| 2026-11-26 (dashboard parity with production) | Localhost and production show the same dashboard from the same commit | Admin UI | The 1280–1360 `.overview-layout` stacking band was removed. It flipped the dashboard shape (rail beside the charts vs. rail as a three-up row below) for a browser at 1360 CSS px, so localhost and the Vercel build six pixels wider looked like different products while both were serving commit `c9f0ee2` — verified by matching prod's CSS bundle byte-for-byte (`index-BdcRuc8e.css`, including `--row-alt`) and finding this commit's `overview-main`/`overview-hero-title` markers in prod's JS. The rail now stays beside the charts from 1280 up: 704 + 320 at 1360 with the live table at 654/654, 660/660 at 1366, 918/918 at 1280 where the sidebar is collapsed. Between 1280 and 1335 that one table scrolls inside its named region by up to 64px. `npm run build` passes; 5/5 Playwright tests pass. No deploy. |
| 2026-11-26 (service landing crash) | A service created in the admin catalogue opens its landing page instead of crashing on an undefined list | Client app | `GET /services/:slug` returns `content: { slug, intro, cardImage, heroImage }`, but `lib/api/service-content.ts` cast that partial object to `ServiceContent`, so `content.includes.map(...)` in `app/service/[slug].tsx` threw `Cannot read property 'map' of undefined` whenever the slug had no bundled editorial entry. `config/service-content.ts` now exports `normalizeServiceContent()`/`genericServiceContent()`; the payload is merged over bundled or generic copy, lists are filtered to non-empty strings, FAQs require a question, and counts must be finite numbers. `getServiceContent` returns the bundled copy when the payload is empty. 3 new unit tests (17 suites, 123 tests pass) and `tsc --noEmit` clean. No device pass, no deploy. |
| 2026-11-27 (Overview layout + service landing copy) | Overview matches the requested layout and admin-authored services carry landing copy | Admin UI; client; backend | `admin-web/src/pages/Overview.tsx` restructured to: KPI row, 65/35 revenue-vs-bookings chart grid, full-width Live bookings, and three equal queue cards (Unassigned jobs / Balance overdue / Unconfirmed cash); `styles/theme.css` sets `.chart-grid` 65/35 and `.overview-queues` 3-col stretch. Playwright smoke now 6 tests incl. layout order/ratios (all pass); `npm run build` passes. `backend/supabase/migrations/20261126150000_service_landing_copy.sql` adds `services.includes/excludes/faqs` (pending local apply; `supabase migration list` shows it unapplied). `GET /services/:slug` selects/returns them; admin catalogue types/UI save them (one item per line; FAQs as `Question \| Answer`); `admin-web/src/lib/database.types.ts` updated for the new columns. Client normalizer already handles partial content; `as`-cast audit found no other unsafe array cast in `client-app/src/lib/api`. |
| 2026-11-27 (booking chat + update badges) | Customer↔lead chat per booking, created automatically on assignment; update-count badges on both tab bars; the ERP opens on Home | Workstream I steps 4–6 ⬜→🟨; ERP/client navigation | `backend/supabase/migrations/20261127120000_booking_chat.sql`: `booking_threads` (one per booking, `lead_id`, customer/lead read markers, `last_message_at`) + `booking_messages`, RLS (customer, lead, assigned technician, desk read; authors write), `can_view_booking_thread()`, `ensure_booking_thread()` on `job_assignments` insert/update with a backfill, and a trigger that bumps the thread. Hono `api` gained `GET /threads`, `GET /threads/:id/messages`, `POST /threads/:id/messages`, returning `viewerId` and per-thread unread. ERP: visible `Chat` tab (`chat/index.tsx`, `chat/[bookingId].tsx`, job-detail “Message customer”), Home as `unstable_settings.initialRouteName`, and update badges from `store/badges.ts` (per-device seen stamps) + `lib/tab-badges.ts` (threads with a newer inbound message, active bookings whose `updated_at` moved, cash rows since seen) rendered in `brand-tab-bar.tsx`, cleared by `markTabSeen()` on focus. Client: `lib/api/chat.ts`, `store/messages.ts` booking threads with `serverId` and real sends, plus a Messages badge summing unread and Bookings beacons — `hasBookingUpdate()`/`markBookingSeen()` compare `updatesSeenAtISO` with assignment, completion, cancellation and cash timestamps; `SegmentedControl.beacons` dots the stage and the active label is `green700`. Checks: `erp-app` and `client-app` `tsc --noEmit` clean, client `jest src/store/__tests__/sync-from-server.test.ts` 6/6 after `syncBookingsFromServer` stamps `assignedAtISO`. The migration and API were written but not applied at that point. Later in the session the stack was recovered and both were verified (next row). No badge count or beacon has been observed at runtime; no device or browser pass. |
| 2026-11-27 (stack recovery + requested polish) | Bookings work again on the local stack; reference format, admin logo/nav badges, cash state copy and order-flow back behaviour | Workstream I verified against the live stack; admin UI | Root cause of the client's failing booking: the **edge-runtime container had exited** (`Exited (255)`), so Kong answered `503` for every `/functions/v1/api/*` call. Restarting `supabase_edge_runtime_backend` returned `health = 200`. Applied with `psql -f`: `20261126150000_service_landing_copy.sql`, `20261127120000_booking_chat.sql` (9 threads backfilled) and `20261127130000_booking_reference_format.sql`; the CLI ledger still marks the psql-applied 2026-11-25/26 migrations unapplied, so `migration up` must not be used here. New `public.new_booking_reference()` and the `bookings.reference` default produce `GBX-` + 10 alphanumerics (A–Z, 0–9), mirrored by `client-app/src/lib/booking-reference.ts` for the offline fallback and recurring seeding. Admin: `admin-web/src/assets/gabfix-logo.png` (copied from the client) replaces the “G” tile in the sidebar, sign-in and small-window notice; new `lib/nav-badges.ts` + `App.tsx` counts feed per-section `nav-badge`s (pending bookings + cancellation requests under Approvals, `requested` quotes, unread support, `submitted` costs, unassigned confirmed bookings, unremitted cash). ERP cash handovers read red “Awaiting confirmation” / green “Confirmed <time>”. Client order flow: `useDraftExit` gained `requestBack`, so header/hardware back steps to the previous stage and only stage one or the X opens “Save as draft?”. Verified: `backend npm test` 12/12; live `POST /bookings` as `customer@gabfix.ug` → 201 with `GBX-KSXUSMIWUF` (probe deleted); `GET /threads` → 200, 3 threads, `viewerId`; `erp-app`/`client-app` `tsc --noEmit` clean; touched-file eslint clean; client jest 6/6; `admin-web` `tsc -b` and `npm run build` pass. Not verified: sidebar counts against a signed-in console, logo rendering, cash colours and back-step behaviour on a device, and phone-to-PC reachability of port 54321 (the client reported a “name resolution failed” fetch error, which is DNS for the API host rather than an API response). || 2026-11-28 (final phase — M2 audit log, C2 account deletion) | The owner can read, filter and export every recorded change, and a customer can permanently delete their account behind D14's safeguards | §11.3 M2 ⬜→🟦 and C2 ⬜→🟦; Workstream C task 7 and Workstream M task 5 built | **Backend:** `20261128120000_audit_log_view.sql` (owner-gated `audit_log_page()`/`audit_log_tables()`; the actor is joined server-side because `audit_log.actor_id` lost its FK in `20261125160000`), `20261128140000_audit_log_summary.sql` (totals for the KPI strip), `20261128130000_account_deletion.sql` (`account_deletions` + desk read policy, `account_deletion_blockers()`, `account_deletion_status()`, `finalise_customer_deletion()` which only the service role may call and which re-checks blockers inside the transaction). **Admin Web:** `lib/audit.ts` (reader, summary, before/after diff, CSV rows), `pages/Audit.tsx` (entity/action/actor/record/date filters, 25-row pager, expandable diff, CSV export using the same filters with a 5 000-row cap), nav item under Business + `canViewPage` owner-only + topbar label, regenerated `database.types.ts`. **Client:** `lib/api/account.ts`, `app/profile/delete-account.tsx` (blockers, password, irreversible warning, confirm sheet, local cache cleanup) and the profile row now opens it instead of the local-only confirm. **API:** `GET /account/deletion`, `POST /account/delete` (blockers re-checked, password confirmed through a real Supabase sign-in, HMAC phone code, blanking RPC, Auth user deleted last so every session ends). **Verified:** `backend npm test` **14/14** (new: owner-only audit reads + filters + summary; deletion blocked by an active booking, wrong password 401, blanking, kept financial rows); live probe end to end (clean status → 409 while a booking was live → 200 after cancel → later sign-in 401, profile `Deleted customer`, 64-hex phone code, booking snapshot blanked); audit RPC as admin/manager/customer 200/403/403; headless Chrome at 1440 on `#/audit` (25 rows, "Showing 1–25 of 665", 9 entities, 174 deletions, expanded 2-field diff, payments filter → 38 rows and a 39-line CSV with the same filter, table 1078/1078, no console/page errors); `admin-web` typecheck + build; `client-app` `tsc --noEmit` + touched-file eslint clean. **Not verified:** the client delete screen was not opened on a device or in the Expo web build; the audit page was reviewed only at 1440 and the CSV was not opened in a spreadsheet; the ERP app is untouched by this batch. |
| 2026-11-28 (G1 payments adapter) | App payments go through a provider-neutral adapter and settle only on a verified callback; the M2/C2 follow-ups are verified | G1 ⬜→🟦; M2/C2 evidence completed | New `20261128150000_payment_intents.sql`, `backend/supabase/functions/api/payment-gateway.ts` and three routes in `index.ts`; client `recordBookingPayment` now creates and polls an intent with a stable retry key. `backend npm test` 15/15 (instant settlement, same-key retry writes one ledger row, over-balance 400, unsigned/wrong-signature webhook 401, amount mismatch 400, failed callback writes no payment, scoped reads). M2 audit page re-checked in headless Chrome at 1280 and 1024 (25 rows, no overflow, only the known favicon 404); the client delete screen opened in Expo web as `customer@gabfix.ug` with live blockers (2 bookings, UGX 200,000 owed, no page errors). `client-app` tsc and eslint clean. Open: real provider adapter after D12, wallet/tip intents, desk view of pending attempts, account-deletion admin view. |

---

### 11.5b Route inventory — 2026-12-27 (refreshed from the 2026-12-19 snapshot)

Snapshot from `grep -oE "app\.(get|post|patch|put|delete)\('[^']+'" backend/supabase/functions/api/index.ts`:
**94 registrations over 85 distinct paths** (was 93 over 85 on 2026-12-19; the 2026-12-27 note said 95 over 86, which was an overcount). New since the 2026-12-19 snapshot: `GET /geocode/reverse` (Google geography) and `DELETE /bookings/:id/guest-link` (revoke).
Every path is covered by the per-client-call table in §11.5. `backend npm test` last run on
2026-12-23: 154 pass, 10 provider skips, local stack. Not re-run 2026-12-27
because the local stack was down.

- **Auth:** `/auth/login`, `/auth/register`, `/auth/refresh`, `/auth/otp/request`, `/auth/otp/verify`,
  `/auth/google`, `/auth/google/exchange`.
- **Account and security:** `/me`, `/account/deletion`, `/account/delete`, `/sessions` (GET/POST),
  `/sessions/:id` (DELETE), `/sessions/sign-out-others`, `/login-activity` (GET/POST),
  `/device-tokens`, `/notification-preferences` (GET/PUT).
- **Catalogue and discovery:** `/catalogue`, `/service-categories`, `/services`, `/services/:slug`,
  `/services/:slug/form`, `/services/:slug/reviews`, `/search`, `/availability`, `/home`,
  `/rate-card/card`, `/places/autocomplete`, `/places/:placeId`, `/geocode/reverse`.
- **Bookings:** `/bookings` (GET/POST), `/bookings/:id`, `/bookings/:id/cancel`,
  `/bookings/:id/schedule` (PATCH), `/bookings/:id/tracking`, `/bookings/:id/receipt`,
  `/bookings/:id/guest-link` (POST/DELETE), `/bookings/:id/cleaner-request` (POST/DELETE),
  `/bookings/:id/reviews` (+ `/photos`), `/bookings/:id/chat/archive`, and the media routes
  (targets, complete, refresh, delete). Legacy `POST /bookings/:id/payments` still exists beside the
  intent routes.
- **Money and growth:** `/bookings/:id/payments/intents`, `/payments/intents/:id`,
  `/payments/intents/:id/reconcile`, `/payments/webhook`, `/payments/pesapal/return/:intent`,
  `/payments/dpo/push`, `/payments/dpo/return/:intent`, `/payments/dpo/back/:intent`,
  `/promos`, `/promos/:code`, `/referrals`, `/referrals/:code`, `/referrals/redeem`,
  `/wallet/numbers` (GET/POST), `/wallet/numbers/:id` (DELETE).
- **Chat and support:** `/threads`, `/threads/:id/messages` (GET/POST), `/threads/:id/media`,
  `/chat-archives`, `/chat-archives/download`, `/support/contacts`, `/support/conversation`,
  `/support/messages`, `/support/tickets` (GET/POST), `/support/tickets/:id`,
  `/support/tickets/:id/messages`, `/support/tickets/:id/resolve`, `/support/tickets/attachments`.
- **Notifications and guest:** `/notifications`, `/notifications/unread`,
  `/notifications/:id/read` (PATCH), `/notifications/mark-all-read`, `/notifications/test-push`,
  `/technician/location`, `/guest/:token` (+ `/data`, `/feedback`), `/guest-feedback`, `/quotes`,
  `/quotes/:id/respond`, `/health`.

B1 route map refreshed 2026-12-19 and again 2026-12-27; no routes are missing from the map.

## 12. Risk register and mitigations

> **Edit required: Enhance.** Keep the risks visible and add owner, likelihood, impact, mitigation status and review date as delivery progresses.


| Risk | Impact | Mitigation |
|---|---|---|
| Architecture and older UI/Phase 2 documents conflict | Rework and inconsistent behaviour | Architecture wins; maintain the alignment checklist |
| Apps use different generated database types | Compile/runtime drift | Regenerate types independently after every schema change |
| RLS gaps hidden by front-end filtering | Customer/staff data exposure | Negative permission tests for every role and object |
| Mock data remains in some Admin Web pages | Staff may act on misleading data | Track each page as mock/live and visibly label development-only data |
| Device testing is deferred | Camera, push, keyboard, offline and native defects appear late | Reserve a device acceptance phase in every milestone |
| Payment/SMS provider not yet selected | Real payment/OTP cannot be completed | Keep provider adapters and fake implementations; do not hard-code provider assumptions |
| D18/D19/D21/D22/D23 remain open | Dependent modules may be built incorrectly | Decision gate before starting dependent implementation |
| Offline replay duplicates or reorders writes | Financial/job integrity issue | Idempotency keys, ordered queue, original timestamps and conflict tests |
| Financial calculations drift across screens | Incorrect commission/reports | Calculate on server and reconcile reports against source rows |
| Staff location collection creates privacy concerns | Unnecessary personal-data exposure | Do not implement GPS trail until D23 defines purpose, scope, access and retention |

---

## 13. Immediate next actions

> **Edit required: Optimize.** Prioritize the next actions against current repository state and dependencies; remove completed actions from the active queue but retain their evidence in progress.


### Next-session plan (planned 2026-11-24, updated 2026-11-24 after implementation)

This plan follows the authoritative architecture and §9 dependencies: stabilise the contract before broad client cutover (Workstream B), complete server-driven catalogue/form behaviour (D), and harden booking creation/dispatch rules (E/F).

| Priority | Work item | Workstream / refs | Status | Deliverable / evidence |
|---|---|---|---|---|
| P0 | **Verify and harden availability** | B, E, F; W0/W4 | ✅ Local smoke | Temporary assigned booking 10:00–12:00 Kampala blocked 09:00/10:00/11:00 on `GET /availability`; surrounding slots remained available; temp rows cleaned. Further skill/window/override cases still worth focused API tests when harness exists. |
| P0 | **Wire client schedule to live availability** | B, D, E; W2/W4 | ✅ Existing (verified by inspection) | `client-app/src/app/book/[slug]/schedule.tsx` uses `useAvailability(slug, selectedISO)` with API-backed `getAvailability` and local fallback; no code change needed this session. |
| P0 | **Enforce availability/capacity server-side on booking create** | B, E, F; W4 | ✅ Local smoke | `POST /bookings` checks 3-hour lead and `availableTechnicianCount` after idempotency replay lookup. Smoke: 201 free slot, 201 replay same key/id, 409 under-3-hour lead, 409 occupied slot, 201 different free slot. Temp rows cleaned. |
| P1 | **Seed and validate service form definitions** | D; W2/W3 | 🟨 In progress | 7 category definitions seeded; booking create validates against the stored definition and snapshots it. This session added `GET /services/:slug/form` (service-level first, then category), client `forms.ts` cache (24 h, stale cache survives offline), `scope.tsx` server-schema registration + `formDefinitionId` on the draft, and `POST /bookings` negotiation (409 `form_version_stale`). Contract test proves a valid id snapshots that definition and an unknown id is rejected. Remaining: admin form builder/version-history UI, service-specific definitions authored in admin, definition migration when answers reference removed fields. |
| P1 | **Media upload contract** | B, D; W3 | ✅ Local smoke + contract test | `booking_media` table + RLS; `POST /bookings/:id/media/targets` and `/complete`/`/refresh`/`DELETE` live; `POST /bookings` returns `uploads` and rejects >10 items / >25 MB / >30 s video / bad mime. Client `media-upload.ts` now uses the signed target, shows retries, and refreshes an expired link. Upload→complete→delete verified by the automated contract test; refresh after upload 409. Device upload not yet verified. |
| P1 | **Fix receipts desk-issue RLS** | G, M; W6 | ✅ Local smoke | Desk/admin/CR can insert a receipt for a booking; `issued_to` must match that booking's customer. Positive (201) and negative (customer 403, wrong customer 403) checked; no audit bypass introduced. |
| P2 | **Route-by-route backend gap map** | B; W0 | ✅ Recorded | §11.5 maps every client `src/lib/api/*` call to route, tables/RPC, access and test status. Next batches: auth, payments/wallet/receipts, security/sessions, referrals/reviews/push. |
| P2 | **Regenerate staff DB types + contract tests** | B; W0/W10 | ✅ Local automated suite | `admin-web`/`erp-app` types regenerated after `booking_media`; both `tsc --noEmit` pass. `backend/tests/api-contract.test.mjs` runs 9 tests (`cd backend && npm test`) over auth, media, booking, form negotiation, cross-customer RLS and receipts RLS; fixtures are removed in `after`. Broader route coverage (quotes/support/notifications/payments) still to add. |

**Session guardrails:** no device/EAS/store verification claims; no commits unless explicitly asked; do not weaken tests/RLS to pass; keep `Gabfix_Architecture_Implementation_Plan_with_Edit_Classifications.md` authoritative on conflicts; update §11 session log and affected progress docs before ending the session.

### Carried-forward actions (not next-session primary scope)

1. **Freeze the baseline:** record current Git state and run typecheck/lint/tests for all three apps plus a clean `supabase db reset`.
2. **Reconcile progress documents:** ensure `gabfix-eco-progress.md`, the setup checklist, ERP release checklist and this plan agree on the same date and status.
3. **Prioritise the technician vertical slice:** complete device verification for sign-in → assigned jobs → job detail → status progression → photos → offline sync → cash.
4. **Complete Admin Web real-data coverage:** prioritise booking detail/decision queues, service/form management, support, costs/commission and reports.
5. **Resolve open decisions in dependency order:** D19 and D22 where they affect data/admin scope; D21 before live-tracking completion; D23 before any staff GPS implementation; D18 before app-customer laundry work.
6. **Start the release evidence pack:** screenshots, device/build details, test logs, migration reset logs, RLS results and known limitations.

### First milestone to call complete

> **Edit required: Enhance.** Keep this as the first integrated acceptance milestone and add explicit pass evidence for each end-to-end step.


The next meaningful milestone should be a **verified end-to-end booking-to-job-to-payment slice**:

- Customer signs in and creates a booking from the server-driven catalogue.
- Server validates the dynamic form and creates the booking idempotently.
- Manager confirms/quotes/inspects as required.
- Dispatcher assigns an eligible technician and a lead.
- Technician receives the job, works through the checklist, captures photos and completes it (including offline recovery test).
- Payment rows and balance update correctly.
- Admin enters job costs and marks them complete.
- Commission becomes eligible only after the defined conditions.
- Customer receives the correct receipt and notification.
- All roles see only the data/actions allowed to them.

This vertical slice proves the core architecture more effectively than completing isolated screens.

---

## 14. Document maintenance rules

> **Edit required: Enhance.** Extend the maintenance rules so every section retains an edit classification and progress claims remain evidence-based.


- Update **§11 Progress Register** at the end of every implementation session that changes code or closes a decision.
- Record only evidence-backed status: file exists, typecheck passes, browser verified, local backend verified and physical device verified are different claims.
- When a feature is complete, record the exact test command, environment, device/browser and date.
- When a decision changes, update the architecture first, then this plan and the app-specific checklists.
- Preserve historical session rows; add a new row rather than overwriting the previous session.
- Keep visual tokens sourced from `client-app/src/theme/tokens.ts`; if the client theme changes, update Admin Web and ERP token copies in the same planned change.
- Do not mark a proposed provider, unresolved decision or future-release feature as confirmed.

**Source files used:** `Full_App_Architecture_2.md`, `gabfix-eco-progress.md`, `Technician_App_Setup_Checklist.md`, `erp-app/ERP_Release_Readiness_Checklist.md`, `client-app/Gabfix_UI_Progress.md`, `client-app/Gabfix_Implementation_Plan.md`, `client-app/Gabfix_App_Ui_2.md`, `client-app/Phase_2_Unified_Implementation_Checklist.md`, `client-app/Client_App_Ecosystem_Alignment.md`, and the uploaded repository source tree.


---

## 15. Architecture alignment addendum — decisions and features added or clarified on 25–27 November 2026

> **Edit required: Enhance.** This addendum extends the existing workstreams and acceptance criteria to match the latest `Full_App_Architecture_2.md` (updated 27 November 2026). It is part of the governing implementation plan. Where it conflicts with an older statement in this plan, this addendum and the current architecture take precedence. Do not rebuild features already present: inspect the current repository, identify the exact gap, then extend or correct it.

### 15.1 Authority, status and implementation discipline

> **Edit required: Optimize.** Replace the old decision-status assumptions with the current confirmed decision ledger and preserve the distinction between decisions, proposals and implementation evidence.

- Architecture baseline: `Full_App_Architecture_2.md`, updated 27 November 2026 after Part 43.
- Counted decisions: **25/25 confirmed**. D26 is an additional confirmed instruction, not a 26th counted decision.
- Decisions are not proof of implementation. For each feature, record separately: architecture agreed; schema/migration present; backend contract present; UI present; automated tests pass; browser verified; physical-device verified; production configured.
- Do not keep D18, D19, D21, D22 or D23 listed as undecided. They are settled.
- Preserve open sub-decisions and proposals in §15.13. Never promote a proposal to a confirmed requirement without an owner decision.
- The architecture's current repository snapshot (Part 42, 27 November) is newer than the 24 November implementation-plan inventory. Re-audit the current repository before marking work missing or complete. In particular, it records 16 Admin Web pages, 32 migrations and a substantial Hono API. The architecture itself warns that name-only searches are not enough to conclude a feature is absent.

### 15.2 D26 — live booking updates and cross-app push delivery

> **Edit required: Create + Enhance.** Create the missing live subscriptions and event fan-out; enhance existing Admin Web listeners, ERP chat/live infrastructure, customer booking status push and notification persistence. Keep chat's existing channel and push behaviour unchanged.

**Confirmed product rule**

Every booking-workflow state change is persisted once, becomes visible in every authorised open app without a manual reload, and generates push notifications for the specified recipients when their app is closed. RLS, not client-side filtering, determines which rows each staff app may receive.

**Open-app behaviour**
- **Client app:** subscribe to one change-signal connection. The connection carries no changed business-row payload. On a signal, refetch the affected customer booking, quote or payment through the existing Hono API. Hono remains the only customer data entry point; do not add direct client-side Supabase row reads. Refresh the open booking as well as relevant list/detail/cache views. Live tracking remains the separate D21 polling design.
- **ERP app:** make the technician's assigned jobs/assignments, relevant bookings, assigned quotes and inspections, and cash handovers live. Manager and desk-role queues update live within their permissions. Home, jobs, job detail, schedule and cash screens must update without reopening.
- **Admin Web:** retain the existing Supabase listener and current page-reload behaviour, including the approximately 1.2-second debounce. Do not implement row-only refresh as part of this scope; it is explicitly deferred until real volume demonstrates a performance need.
- **Reconnect:** when an app returns to foreground or regains connectivity, perform one reconciliation/refetch so missed events do not leave stale state. Keep the ERP offline action queue and its idempotent replay.

**Push recipient rules**
- Customer: booking-event pushes always bypass quiet hours.
- Technician: booking-event pushes always bypass quiet hours, including assignment, changes to their job, reassignment/removal, cancellation and rescheduled time.
- Manager: push on every progress step, including technician accept/decline, on-the-way, started, completed and cancellation (owner answer 2026-12-15).
- Admin: **owner answer 2026-12-15:** keep the current admin volume — admins get every progress step. They also keep their current ticket notification.
- Customer relations: new bookings requiring confirmation, new chats, new tickets (sent at once, with no on-shift check — owner answer 2026-12-15), and the manager's decision on a cancellation request for a booking they created or can request cancellation on.
- No self-push: the actor who made a change is excluded from that event's push recipients.
- One push per event per recipient, even if multiple triggers touch several rows. Keep the in-app `notifications` row as the durable notification record.
- **Owner answer 2026-12-15 (quiet hours):** manager, admin and customer relations booking pushes follow each user's `notification_preferences` (default 21:00–07:00, Africa/Kampala). Customer and technician booking pushes always deliver.
- Promotions, reminders and plan offers continue to obey quiet hours. Booking-event bypass does not disable quiet hours globally. Sales events (proposal decision, commission decision/payment, follow-up reminder) also obey quiet hours (2026-12-16).
- Chat remains on its existing independent live channel and push rules (D13); do not merge chat message delivery into the booking event pipeline.

**Event coverage to implement and verify**
- Booking created; confirmed; technician assigned; scheduled/rescheduled; accepted/declined; on the way; started/in progress; completed; cancelled by customer/staff; cancellation request raised/decided; quote sent/accepted/declined/expired; payment received/failed; cash handover recorded/disputed; inspection required/scheduled/submitted; job cost entered; new ticket; chat message. Sales workspace events (2026-12-16): proposal decided, commission approved/rejected/paid, follow-up reminder due.
- Use the event/recipient matrix in the current architecture's D26 event map as the implementation reference. The map contains some rows marked “Review”; those are not automatically confirmed. The two former open questions are decided (2026-12-16): customer push on technician assignment stays as today, and customer actions cause no extra staff pushes.
- Add a canonical event identifier/idempotency key for each logical state-change event and enforce uniqueness per recipient/event so multiple database triggers cannot create duplicate pushes.
- Ensure actor identity is available to recipient resolution, including actions originating from customer, technician, manager, admin and customer-relations interfaces.
- Use database-triggered/outbox-style event creation and separate delivery processing where appropriate; keep Expo push sending in server-side Edge Function code. Do not send pushes directly from app clients.
- Define stable notification types, deep-link destinations and payload minimisation. Never include technician phone numbers in customer payloads.

**Implementation tasks**
1. Audit current `supabase_realtime` publication and RLS for every required table and role; add only missing publication entries/policies.
2. Add client change-signal subscription and API refetch coordination; test that the live channel does not expose row contents.
3. Add ERP subscriptions for jobs, assignments, bookings, quotes, inspections, handovers and role queues; update query/cache invalidation and screen state.
4. Preserve Admin Web's existing debounced page reload and verify all role-visible data remains protected.
5. Implement recipient resolution, actor exclusion, quiet-hour category rules, deduplication and durable notification records.
6. Add/extend push delivery, retry, invalid-token cleanup and Expo receipt handling.
7. Add foreground/background/terminated-app handling and deep-link routing for every notification destination.
8. Add a single reconnect reconciliation path; ensure it does not replay duplicate actions or notifications.
9. Check Supabase Realtime connection limits and channel lifecycle; this is an explicit open technical check.
10. Update the D26 event matrix in the implementation docs whenever an owner decision changes.

**Acceptance**
- With multiple role accounts open, each sees permitted booking changes without reload; unauthorised accounts see neither rows nor signals that disclose protected information.
- Client live signal causes Hono refetch; the client never reads changed rows from Realtime.
- Closing each app and triggering each event delivers exactly one push to each confirmed recipient, excluding the actor.
- Customer and technician booking pushes arrive during quiet hours; promotional/reminder/plan messages still respect quiet hours.
- Manager receives each progress step; admin keeps every progress step (owner answer 2026-12-15); customer relations receives only its defined events.
- Repeated trigger execution and multi-table writes still produce one push per event/recipient.
- Chat live updates and pushes continue to work independently.
- Background/foreground reconnect repairs missed state without duplicate writes or pushes.

### 15.3 D22 — Admin Web framework, theme, access and role-scoped pages

> **Edit required: Optimize + Enhance.** Keep the existing React/Vite SPA and all 16 existing pages; do not migrate to Next.js or rewrite the page foundation. Add role-aware access and only the missing pages/controls.

**Confirmed**
- React with Vite remains the framework. The app is signed-in and does not need SSR or search indexing. Next.js is not used.
- Admin Web keeps the Client App theme, not the ERP palette.
- Admin sees all Admin Web functionality.
- Manager sees operational work: bookings, approvals, quotes, payments, cash, costs and support queue.
- Customer relations sees support, customers and only bookings they created or can request cancellation on.
- Technicians, laundry operator and sales operator do not use Admin Web; their workspaces are in the single ERP app.
- The exact page-by-page access list is to be settled as pages are built.

**Carry-forward scope from the gap analysis (not separately confirmed as detailed page specifications)**
- PWA installation.
- Replace the two hard-coded demo accounts with real sign-in.
- Dispatch with ranked technicians.
- Quotes, support inbox, abandoned bookings, staff/invites, laundry orders, live map, audit log and reviews.
- Do not create a stores/stock page; D24 removes that domain.

**Implementation tasks**
1. Keep Vite, current routing/build setup and existing 16 pages. Reconcile the existing pages (Approvals, Bookings, Cash, Catalogue, Chat archive, Cleaners, Costs, Customers, Forms, Overview, Payments, Promos, Quotes, Reports, Services, Settings, Support) with the latest architecture inventory.
2. Implement real sign-in and remove hard-coded demo-account authentication. Preserve local-only seed users for development.
3. Apply role and capability gates to navigation, routes, queries, row actions, exports and detail drawers. Hiding a menu item is not security; enforce RLS/RPC checks too.
4. Define and test the page-by-page permission matrix as each page is completed. Customer relations must not gain manager/admin booking controls or unrestricted customer booking access.
5. Build the missing Admin Web pages/flows listed above only after checking whether current pages/components already cover them.
6. Implement ranked dispatch using the agreed availability/skills/trade/crew constraints once the precise ranking inputs are verified in the architecture and schema.
7. Keep the existing listener and 1.2-second page refresh behaviour under D26.
8. Implement PWA installation as a separately testable enhancement; do not let it block core browser functionality.
9. Keep the client app theme tokens, typography and semantic statuses.

**Acceptance**
- Each of the three Admin Web roles sees only the approved navigation, records, actions and exports.
- A customer-relations account cannot confirm bookings, make admin-only cost changes or access unrelated bookings by changing a URL.
- Admin retains full scope; manager receives operational scope; sales/technician/laundry roles cannot sign into or use Admin Web as operational workspaces.
- Vite production build and responsive/keyboard/accessibility checks pass; PWA install is verified where supported.

### 15.4 D19 — one-time legacy customer import only

> **Edit required: Create.** Add a controlled, one-time import procedure. Do not build a general legacy migration or import historical transactions.

**Confirmed scope**
- Import legacy customers only, from an export of the live legacy database.
- Convert imported phone numbers from legacy +256 form to the canonical 07 form under D25.
- Everything else starts clean: no legacy orders/jobs, balances, invoices, laundry orders, laundry price list, services, stock, staff, location trails/rollups, checklists or share tokens.
- Old money owed under the legacy system remains outside the new system and must be collected outside Gabfix.
- An imported customer is a staff-held customer record without an app account. They are not a newly acquired customer and must not receive a welcome discount or referral reward.
- If they later sign up and verify the same phone, link the app account to the imported customer record and hand over their upcoming bookings where applicable.
- The live legacy customer export was not included in the reviewed ZIP; the owner must provide it. Do not use demo seed data as a substitute.

**Proposed, not yet confirmed — keep configurable/subject to owner approval**
- Import name, canonical phone and email if present; omit company, type and balance.
- Skip invalid-phone rows into a review report; merge duplicate canonical phone numbers.
- Run a local one-off script with a dry-run/count report before commit.
- Preserve `legacy_id` and `imported_at` metadata.
- Customer relations, manager and admin can search imported customers; sales operators cannot browse the global imported list.
- Send no messages as a result of import.
These field, duplicate, invalid-phone and access details are proposals in the architecture, not confirmed owner decisions. Do not silently treat them as final.

**Implementation tasks**
1. Create a documented import mapping and validation report, with the proposed fields clearly flagged for owner sign-off.
2. Implement a repeat-safe, auditable one-time script; require explicit confirmation before applying writes.
3. Normalize all phone values through the canonical D25 helper; never accept or persist a second phone format.
4. Mark imported profiles as staff-held/no-app and exclude them from acquisition promotions/referral eligibility.
5. Implement verified-phone account linking and upcoming-booking handover without creating duplicate customers.
6. Keep all legacy financial/order data out of the new database.
7. Record counts, skipped rows, duplicate handling and import timestamp; do not log unnecessary personal data.

**Acceptance**
- Dry run reports source count, valid count, invalid count and duplicate candidates without writing.
- Re-running the import cannot create duplicate customers.
- Imported customers receive no welcome discount/referral and no unsolicited message.
- A verified sign-up links to the imported record correctly.
- No legacy balance, order, invoice, laundry order, staff or stock data is imported.

### 15.5 D18 — laundry is walk-in only; shop workflow details

> **Edit required: Optimize + Enhance.** Remove contradictory app-customer laundry-order assumptions and extend the existing ERP laundry domain for the confirmed shop workflow.

**Confirmed**
- Customers cannot place laundry orders through the Client App and do not see laundry orders there.
- Laundry shop orders are walk-in. The shop enters orders in person and the laundry operator may enter orders for customers who phone.
- Remove laundry status pushes to customers (received, washing, drying, ready, delivered).
- Keep “Laundry and ironing” only as a cleaning-booking add-on performed by the technician at the customer's home. It is not a shop laundry order.
- Do not build the Laundry category and pickup/delivery form from older client UI design documents.
- Laundry operator creates/edits shop orders and shop price list. Manager and admin are read-only for laundry data.
- Each order contains line items: description, quantity, unit (kg or item), unit price and amount. Amount is quantity × price, or manually entered for an unusual line. Total is sum of lines.
- Optional order details: weight in kg, piece count and promised-by time.
- Paid and balance are derived from payment rows; users do not type these totals. Payment does not change order stage.
- Separate shop price list: name, unit and unit price. Selecting a price-list item pre-fills a line; operator can override price or enter a custom line. Price changes affect new orders only because saved lines retain their unit price.
- Server-generated independent order number such as `LDY-00001`; numbering starts at 1 and is separate from booking references.
- Laundry ticket/receipt shows shop name/phone, order number, customer, lines, total, paid, balance, promised-by time. Part-paid orders display “part paid”. Share as PDF via WhatsApp from the operator's phone or print. No guest link.
- When stage becomes Ready, show a “Send ready message” action. It opens WhatsApp or the phone messaging app with prefilled text containing shop name, order number, remaining balance and opening hours; operator manually sends.
- Laundry has no VAT. Booking VAT remains 18% and separate.
- Laundry earns no commission and has no job costs.

**Implementation tasks**
1. Audit and correct Client App catalogue/category/forms to ensure no customer laundry-order entry point or laundry-order list exists. Preserve the at-home booking add-on.
2. Complete ERP Laundry Operator workspace: order list by stage, create/edit order, customer details, line editor, price-list management, payment rows, ticket/receipt, Ready action, pickups/deliveries due today, shop cash and machines in use.
3. Add/verify order-line and price-list schema (the architecture snapshot noted these were not found by name; inspect existing schema before creating tables).
4. Enforce laundry role write access and manager/admin read-only access in RLS and server operations.
5. Implement immutable saved line prices and server-calculated totals/paid/balance.
6. Implement concurrency-safe LDY numbering and the shared server receipt generation with laundry-specific numbering.
7. Ensure the receipt/PDF has no VAT line and no technician, booking or guest-link data.
8. Implement the Ready message as a deep link to WhatsApp/SMS composer; do not claim the message was sent until the operator sends it.
9. Keep laundry shop cash separate from technician-held booking cash.
10. Verify machine/equipment and machine-log workflow; do not introduce stock or inventory.

**Acceptance**
- Client users cannot create, browse or receive status notifications for shop laundry orders.
- At-home “Laundry and ironing” remains selectable where the booking service allows it.
- Laundry operator can create a multi-line order, apply/override shop prices, record payments and issue a unique ticket.
- Paid/balance values are derived and stage remains unchanged by payment.
- Manager/admin can read but cannot mutate laundry orders or price list.
- Receipt has no VAT and shows accurate part-paid state; Ready message is prefilled but manually sent.
- No laundry customer push is generated.

### 15.6 D21 — customer live map and manager/admin live map

> **Edit required: Enhance.** Implement the exact limited tracking experience; do not expose a continuous customer trail or technician phone number.

**Customer tracking**
- Show the map only while the assigned technician is “On the way”; remove it on arrival.
- Customer sees only the latest live position, never the historical trail.
- Poll the server approximately every 10 seconds; do not create a constant customer live connection for tracking.
- ETA is calculated server-side using a maps service and refreshed approximately once per minute.
- If ETA/maps service fails, keep the map and omit ETA.
- If no new location arrives for about three minutes, show “Looking for the latest location”, grey the last position and alert the manager. Restore normal display when updates resume.
- The customer tracking payload must never contain technician phone number. Replace the previously implemented Call action with Chat, using the D13 booking chat.

**Manager/admin tracking**
- Provide a live map of every technician currently on the way, with destination and last-heard timestamp, refreshed approximately every 10 seconds.
- This live operational map is separate from the whole-day staff trail in D23.
- Apply role restrictions and do not expose this map to customer relations or technicians unless a later decision authorises it.

**Implementation tasks**
1. Audit the current tracking hook, payload and screen. Remove phone number from server response, client types, logs and UI; replace Call with Chat.
2. Implement server-side location/ETA response and map-provider adapter; make ETA failure non-fatal.
3. Implement 10-second polling with lifecycle-aware pause/resume and sensible backoff; do not confuse it with D26 Realtime subscriptions.
4. Implement stale-position threshold, grey last marker, recovery state and manager alert after approximately three minutes.
5. Add the manager/admin live map with destination and last-heard time, refreshed around every 10 seconds.
6. Log map opening only if/when the open question is resolved; do not assume logging is confirmed.
7. Verify location access, destination visibility and data minimisation with RLS/server tests.

**Acceptance**
- Customer map appears only during On the way and disappears on arrival.
- Customer never sees a trail or phone number; Chat is the contact action.
- Position refreshes at the specified cadence; stale position is visibly greyed and manager alerted after the specified silence.
- ETA refreshes independently about once per minute and its failure does not hide the map.
- Manager/admin map shows only technicians on the way, their destination and last-heard time.

### 15.7 D23 — whole-working-day technician GPS trail and privacy controls

> **Edit required: Create.** Add the separate shift-based trail, retention, privacy and audit workflow. This is not the D21 customer tracking map.

**Confirmed**
- Record technician locations throughout every scheduled working day, from scheduled shift start to shift end, not only while assigned to a job.
- No recording outside working hours. The shift follows the technician's schedule.
- Record approximately one point per minute during normal work; the same recording speeds up while the technician is on the way.
- Store locally while offline and upload later.
- Only manager and admin can view trails. Technicians can view their own trail. Customers cannot see trails.
- Show a clear in-app indicator while recording. Tell technicians about tracking when they accept their staff invite.
- Stop recording at shift end.
- Retain trails for 90 days, then delete automatically. If a trail is tied to an open dispute, retain it until that dispute is resolved.
- Every trail view is logged.
- Staff location trail applies to technicians only unless the owner changes the decision.

**Implementation tasks**
1. Implement scheduled shift start/end handling and permission/background-location lifecycle for supported devices.
2. Build a persistent local location queue with timestamps, ordering, retry and deduplication; sync on connectivity without losing the original capture time.
3. Use battery-conscious sampling (about one point/minute) and a faster cadence while On the way; do not create two independent location recorders.
4. Implement clear recording indicator and staff onboarding/invite disclosure.
5. Build technician self-view and manager/admin trail viewer, with server-enforced access.
6. Log every trail view with viewer, technician, timestamp and relevant record scope.
7. Add 90-day scheduled cleanup and dispute-linked retention hold/release.
8. Separate `staff_locations`/trail data from D21's current-location/tracking state; inspect current migrations before choosing final table names.
9. Add device permission denial, background restrictions, battery, offline, shift-change and app-termination tests.

**Acceptance**
- No location is captured outside the technician's scheduled working hours.
- Indicator is visible for the entire recording period and stops at shift end.
- Offline points upload later in order without duplicates.
- Technician sees only their own trail; manager/admin can view; customer and other roles cannot.
- Every view is audited.
- Normal trails are deleted after 90 days; dispute-linked trails remain until resolution, then become eligible for deletion.

### 15.8 D17 and D7 — first-release scope, role workspaces and sales commission

> **Edit required: Enhance + Create.** Make the confirmed first-release scope explicit in delivery sequencing and implement the role workspaces and commission lifecycle; do not revive dropped legacy modules.

**First-release items**
- Task checklist (not the inspection checklist and not a materials/stock list): technician ticks tasks during the job; required items block completion; ticks work offline and sync through the existing action queue.
- Job costs: admin cost entry and “Costs complete” action ship in the first release.
- Reports and invoices ship in the first release.
- Legacy follow-ups merge into the Customer Relations support queue so the team has one queue. Sales operator's own lead follow-ups remain a separate personal workflow.
- Already-designed first-release features remain in scope: technician day/schedule views; dispatch and crew assignment; staff invites/device reset; laundry orders; offline queue; audit log.
- Sales operator has eight ERP screens: dashboard, leads, proposals, follow-ups, My commission, My customers, New proposal shortcut and lead pipeline. No leaderboard.
- Manager monthly commission approval list and Admin payout screen ship in the first release.
- Order proposals ship in the first release: salesperson or customer relations proposes, manager confirms after phone check, and only manager cancels.
- Home screens by role are defined below.
- Later release only: editable notification wording and double-entry books. Delivery notes/geofences are later. Asset depreciation is dropped permanently. Manual timesheets/payroll hours are dropped; fixed staff pay means no timesheet screens. Job timer remains for overrun alerts and travel time.

**Commission rule (confirmed)**
- Commission is 3% of net income, where net income = booking price before VAT minus that booking's job costs.
- If net income is negative, commission is zero.
- Commission is earned only after the job is completed, payment is received and admin marks costs complete.
- This replaces any flat-fee commission model.
- Sales operator sees their own commission amount and job status only; do not expose job costs or net income.
- Manager receives monthly approval list; Admin receives payout screen and can adjust the list before paying.
- Laundry orders do not earn commission.

**Implementation tasks**
1. Build versioned checklist definitions per service and per-booking task ticks. Keep checklist definitions distinct from dynamic service forms and inspection checklists.
2. Enforce required-item completion in the server-side job-completion transition; UI disabling alone is insufficient.
3. Queue checklist ticks offline with idempotency keys and original timestamps; test conflict/replay.
4. Complete job-cost entry and completion controls for Admin; gate manager cost visibility behind the still-open capability decision.
5. Implement the commission calculation as a server-side function/RPC with deterministic recomputation and audit; do not let clients submit commission values.
6. Implement monthly manager approval, admin payout and immutable payout history.
7. Complete all eight Sales Operator screens and ensure RLS restricts leads, proposals, follow-ups, customers and commission to the operator's own records.
8. Merge legacy follow-ups into Customer Relations' support queue without merging the sales operator's private follow-ups.
9. Complete first-release reports and invoices; verify PDF generation in the Edge Function runtime and stable numbering before release.
10. Keep timesheets, payroll-hour entry, leaderboard, depreciation and stock/materials lists out of scope.

**Acceptance**
- A required task tick blocks completion in both UI and server.
- Checklist ticks survive offline/reconnect without duplicate records.
- Commission formula and eligibility gates match the confirmed rule exactly; negative net income yields zero.
- Sales operator cannot inspect another operator's records or see costs/net income.
- Manager can approve monthly commissions; Admin can pay and audit them.
- Reports, invoices and merged support follow-ups are usable in first release.
- No dropped legacy feature is accidentally reintroduced.

### 15.9 Role-specific ERP home screens

> **Edit required: Enhance.** Replace a generic shared dashboard with role-specific home content while retaining the existing app shell and navigation.

- **Technician:** today's jobs, inspections assigned to them, cash owed and tips received.
- **Customer Relations:** tickets/chats awaiting reply, follow-ups due today and customer search at the top.
- **Sales Operator:** today's follow-ups, New proposal shortcut, lead pipeline by stage and commission earned this month (amount only).
- **Manager:** bookings awaiting confirmation calls, cancellation requests, staff notes in the decision queue, monthly commission list when ready for approval, and today's team jobs.
- **Admin:** costs awaiting entry/completion, commission ready to pay, cash held by technicians, staff invites/deactivations; explicitly no job list.
- **Laundry Operator:** laundry orders by stage, pickups/deliveries due today, shop cash and machines in use. This home layout is confirmed “for now” and can change in a later version.

**Acceptance:** sign in as each role and verify the first screen, metrics, actions and query scopes. No role should see another role's dashboard content by changing route parameters or cached state.

### 15.10 D24 — remove stock/inventory; implement job costs and margin

> **Edit required: Optimize + Create.** Remove any remaining store/stock/purchasing/tool-checkout implementation or navigation, and complete the job-cost domain.

- There is no store, stock, inventory, purchasing or tool checkout in any release. Asset depreciation is also dropped.
- Job costs are entered by Admin and tied to the booking/job. Reports calculate margin from booking revenue and costs.
- Commission uses those job costs as defined in §15.8.
- Manager visibility of the underlying costs/amount breakdown is still an open capability decision. Until decided, enforce admin-only cost detail; do not infer that manager can see it.
- Keep technician cash held, cash handovers and cash disputes as their separate D10 domain; do not conflate cash with job costs.

**Acceptance:** no stock-related screen, table workflow or role permission remains active; cost and margin access is enforced server-side; cash-held reconciliation remains intact.

### 15.11 D25 — canonical phone number format: 07 only

> **Edit required: Optimize.** Apply the confirmed 07-only standard consistently across every app, API, import, staff/customer form and communication boundary.

- User-entered and stored local phone numbers use the 07 form only.
- Do not reintroduce +256 input chips, +256 entry acceptance or a nine-digit alternate rule. Legacy +256 data is converted at the import boundary (D19).
- Use the canonical shared-per-app helper semantics (generated/copied implementation, not a shared source package) for formatting, validation and comparison.
- Enforce at API/database boundaries as well as UI. Normalize old/legacy values before they enter current records.
- Keep the separate technician-chat content rule: phone numbers typed into chat are blocked; its exact detection rule remains open and must not be guessed.

**Acceptance:** automated tests cover all app forms, API payloads, imported records and database constraints; only valid 07-form numbers are accepted/stored; no +256 entry affordance remains.

### 15.12 D13–D16 and D14–D15 cross-feature details to carry into delivery

> **Edit required: Enhance.** Add the following acceptance details to existing Workstreams C, I, J, K and L; these clarify already-decided behaviour and must not be lost in implementation.

**D13 — support, tickets and technician chat**
- Keep one ongoing support conversation per customer and separate numbered/categorised Help tickets with status; Customer Relations works both from one queue.
- Technician chat is booking-scoped and between customer and lead technician only. It opens when lead is assigned, closes read-only when job completes, and preserves history if the lead changes.
- Customer Relations may read technician chat but receives no technician-chat message notifications.
- Chat accepts text and photos; phone numbers in message text are blocked. Exact detection rule remains open.
- New ticket/reply notifies Customer Relations. Resolved tickets notify customer and can be reopened for seven days; after that a new ticket is created. Tickets may link to a booking and accept up to three screenshots, processed under booking-media rules.

**D14 — account deletion**
- Deactivation remains reversible; permanent deletion is a separate irreversible customer-only process. Staff accounts are deactivated, never permanently deleted.
- Customer confirms deletion with password. Block deletion while there is an upcoming booking, unpaid balance or open cash dispute. Sign out all sessions; account cannot be reactivated.
- Blank personal fields: name, phone, email, photo, saved addresses, saved mobile-money numbers, push tokens and chat/ticket text. Retain bookings, payments, cash, commission, tip and referral records, displayed as “Deleted customer”.
- Retain a keyed one-way phone code to prevent casual repeat welcome-discount/referral claims; do not retain raw phone for this purpose. Keep a non-identifying deletion record. Any referral payout already owed remains payable. Phone deletion requests are handled by manager/admin.

**D15 — guest links, receipts and legal pages**
- Staff-created bookings may have a private guest link. The page displays readable receipt and payment state, PDF download, app download link and one-time feedback form.
- Do not expose technician phone or full address; show area only. Use a long random token. Hide booking details 30 days after completion (duration is admin-configurable), then show a contact-company message.
- Guest feedback is a star rating with optional comment, once per booking, sent to Customer Relations and separate from technician rating.
- One server-generated receipt contract across app, guest page and PDF; one receipt number per booking listing all payments; VAT and discounts are separate lines. Laundry uses its separate LDY order number and no VAT (§15.5).
- Public legal pages: terms, privacy, payment/refund. Privacy policy describes deletion; referral terms omit “no cash value”.
- Confirm the app download page address and whether guest feedback notifies Customer Relations; do not invent the URL or notification behaviour while those details remain open.

**D16 — recurring plans**
- Support weekly, several-times-a-week, monthly and custom intervals (any interval in days or weeks, including daily), plus chosen day/time.
- Admin-editable 3% repeat discount; apply on every plan visit. Promo and friend-referral discount apply only to first visit.
- Generate a rolling window of next week's visits and extend as time passes. First visit can start three days after booking; admin can change this lead time.
- Each visit is its own booking and receipt. Payment is per visit after service or by deposit; never auto-charge. Remind customer to pay each visit.
- Plan supports skip, pause, resume and end. Keep optional preferred lead technician from initial booking; manager assigns when possible, substitutes when unavailable and tells customer beforehand. Customer can request a different technician from Plans subject to availability.
- Block account deletion while an active plan exists; customer must end plan first.
- Verify whether existing plan schema/routes are present before creating them; the architecture snapshot's name-only check did not find a `plans` table.

**D12 — payment/SMS adapters**
- Owner selects providers later. Keep provider-neutral adapters and fake payment gateway for development until selection.
- Africa's Talking is ruled out on cost. Do not hard-code Flutterwave/Pesapal as chosen providers; they are proposals only.
- SMS codes remain mocked in development. Until a provider is live, staff contact customers without the app by call/WhatsApp.
- Gateway-fee bearer and card availability at launch remain open. Do not implement fee assumptions as confirmed policy.

### 15.13 Explicit open points and proposals — preserve without silently deciding

> **Edit required: Enhance.** Maintain this as the current decision register and remove stale open/closed statuses only when the architecture changes.

| Item | Status in current architecture | Implementation treatment |
|---|---|---|
| Payment gateway | Owner chooses later; Flutterwave/Pesapal are proposals only | Keep fake gateway and adapter; no provider-specific production dependency |
| SMS provider | Owner chooses later; Africa's Talking ruled out | Keep provider-neutral adapter; mocked codes and manual contact fallback |
| Gateway fee bearer | Open | Do not assume customer or business pays |
| Card payments at launch | Open | Keep capability configurable; do not advertise as confirmed |
| Customer push on technician assignment | Decided 2026-12-16 (owner) | Keep current behaviour: the customer push on assignment stays as today |
| Extra staff pushes caused by customer actions | Decided 2026-12-16 (owner) | Keep current behaviour: no extra staff pushes caused by customer actions |
| Supabase Realtime connection limits | Technical validation open | Load-test and document limits before release |
| Admin Web page-by-page access | Settled incrementally as pages are built | Maintain page/role matrix and test every route/action |
| Manager visibility of job costs | Decided 2026-12-16 (owner) | Admin-only cost detail and commission amounts; managers do not see them |
| Technician-chat phone detection | Exact detection rule open | Block obvious phone-number content using a documented interim rule only if approved; do not claim exact policy is settled |
| Commission details | Decided 2026-12-16 (owner): sales stages Lead → Contacted → Proposal → Won/Lost; commission entry created at Won at 3% of the linked booking total, else the proposal amount; commission amounts admin-only | Implement the confirmed 3% rule at Won; keep travel-time and other sub-rules configurable |
| Travel time and daily hours cap | Open | Keep configurable; do not hard-code policy as confirmed |
| Additional technician trades | Open | Do not restrict schema in a way that prevents future trades |
| Critical notifications outside D26 | Open | Only confirmed booking-event bypass applies; promotions/reminders/plans still use quiet hours |
| D21 tracking map-open audit | Open | Do not add as a confirmed requirement |
| D19 import field/duplicate/invalid-phone rules | Proposed, not confirmed | Obtain approval before final import mapping |
| D18 price-list deactivation/source audit details | Proposed, not confirmed | Keep history safe; seek owner decision before enforcing extra workflow |
| D18 ready-message sent-at tracking/automatic SMS future behaviour | Proposed, not confirmed | Implement confirmed manual composer action; leave automation/extra metadata optional |
| D15 app download URL and guest-feedback notification | Open | Use configuration placeholders; do not invent values |
| D22 exact page-by-page list | Open as pages are built | Keep access matrix current |
| ERP colour token values | Direction confirmed; exact adjusted palette is a design detail | Propose a restrained variant and document owner-approved tokens |

### 15.14 Cross-cutting schema, API, security and operations checklist

> **Edit required: Enhance.** Add these controls to Workstreams A, B and the relevant domain workstreams; avoid duplicate implementations.

- Inspect existing migrations and routes before adding tables. The current architecture's Part 42 snapshot says several entities were not found by name, but explicitly warns that name-only search does not prove absence.
- Apply RLS in the same migration that creates every table. Add negative tests for every role and ownership boundary.
- Use additive migrations; retain financial/audit history and avoid destructive schema changes once real data exists.
- All retryable writes carry idempotency keys. This includes live event generation, checklist ticks, location uploads, laundry order/payment writes, import jobs and commission/payout operations where retries are possible.
- Keep customer app data access through Hono; live signals are not a second data API. ERP/Admin ordinary reads and permitted CRUD remain under Supabase RLS; sensitive transitions use RPC/Edge Function/Hono paths as architecture directs.
- Use server-side calculation for totals, VAT, balances, receipts, commission, ETA and state transitions. Never trust client-calculated financial totals or role claims.
- Keep audit history for privileged decisions, cash corrections, costs, payouts, deletion and trail viewing.
- Use private Storage for customer/job/inspection/chat media and signed URLs with expiry; public catalogue imagery remains separate.
- Use stable event/error contracts and plain-language UI states; ensure push deep links route to the correct role-authorised screen.
- Scheduled work must cover plan visit generation/reminders, guest-link expiry/hiding, 90-day GPS cleanup with dispute holds, notification/push housekeeping and other already-planned reminders.
- Keep dev seed credentials local-only; use separate dev/staging/production secrets and projects. Do not run the customer import against production until dry-run and backup/recovery procedures are approved.
- Update generated database types independently in ERP and Admin Web after schema changes; do not introduce a shared package.

### 15.15 Delivery sequence update

> **Edit required: Optimize.** Reorder remaining work to respect the newly confirmed cross-app dependencies while preserving already completed work.

1. **Re-baseline:** compare the current repository to the 27 November architecture snapshot; reconcile existing migrations, routes and 16 Admin Web pages. Mark each feature as present/partial/missing only after code inspection.
2. **Close security and core contracts:** RLS/role matrix, D25 phone standard, account deletion safeguards, server-side state transitions and idempotency.
3. **D26 event foundation:** canonical booking event/outbox, event-recipient resolution, actor exclusion, deduplication and notification persistence.
4. **D26 app connections:** client signal-only subscription + Hono refetch; ERP live queues/screens; preserve Admin Web listener; reconnect reconciliation.
5. **D26 push delivery:** recipient rules, quiet-hour categories, deep links, retries and Expo receipt/token cleanup.
6. **Booking/dispatch and D21 tracking:** finish ranked dispatch, customer map and manager/admin on-the-way map; remove technician phone from tracking payload.
7. **D23 shift trail:** schedule-bound location capture, offline queue, privacy indicator, role-limited trail viewer, audit and retention.
8. **First-release ERP modules:** role homes, task checklist, Sales Operator eight-screen workspace, manager commission approval and Admin payout/cost workflow.
9. **D18 laundry:** complete walk-in-only operator workflow, lines/prices/LDY ticket, payment derivation, no VAT, manual Ready message and no customer pushes.
10. **D16/D15/D14:** plans, guest links/receipts/legal pages and permanent customer deletion, with cross-dependency tests.
11. **D19 import:** only after phone normalisation and account-linking tests; execute only with owner-provided live export and approved import mapping.
12. **Reports/invoices/support queue:** complete first-release documents, merged follow-ups and audit/report access.
13. **Device and release acceptance:** real Android/iOS development builds, push, location/background permissions, offline recovery, camera/media, deep links, accessibility and staging deployment.

### 15.16 Addendum acceptance and document maintenance

> **Edit required: Enhance.** Make this delta register part of release sign-off.

A feature added by this addendum is complete only when its UI, server contract, schema/RLS, automated tests, role-negative tests, browser/device acceptance (as appropriate), operational monitoring and documentation are all recorded. Keep the status ledger in §11 aligned with these sections. In particular:
- Do not call D26 complete because the Admin Web listener exists; client and ERP live surfaces, recipient-specific pushes, deduplication and reconnect must pass.
- Do not call D21 complete because a customer map renders; its visibility window, polling, ETA fallback, stale-position state, manager alert and no-phone rule must pass.
- Do not call D23 complete because a location table exists; scheduled capture, offline sync, visible indicator, access controls, view audit and retention must pass.
- Do not call D18 complete because a laundry order table exists; lines, separate price list, LDY numbering, receipt, payments, no VAT, Ready composer and role restrictions must pass.
- Do not call D19 complete because an import script exists; it must be one-time, dry-run reviewed, phone-normalised, repeat-safe and limited to customers.
- Do not call D22 complete because Vite builds; real authentication, page/role matrix and route/action enforcement must pass.
- Do not call first-release scope complete while role homes, task checklist, sales workspace, commission approval/payout, costs, reports or invoices remain unverified.

