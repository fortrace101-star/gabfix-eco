# Overview page: relayout, corrections and missing features (admin web)

Status: proposal, ready to build
Scope: `admin-web/src/pages/Overview.tsx` and what feeds it, plus the small shared-data and backend changes it needs
Based on: reading `pages/Overview.tsx`, `components/GuestFeedbackCard.tsx`, `lib/queries.ts` (how bookings, payments and cleaners are built), `lib/notifications.ts`, `lib/nav-badges.ts`, `lib/live.ts`, `lib/auth.ts` (roles), `data.ts`, `types.ts`, the `Cash`, `Reports`, `Bookings` and `Support` pages, the layout CSS in `styles.css` and `styles/theme.css`, and `gabfix-admin-ui-optimization-plan.md`. The app was not run; findings come from the code. Companion to `support.md` and `topbar.md`.

---

## 1. Goal

The Overview is the first screen of a shift. It should answer, in this order and without scrolling:

1. **What needs me right now?** (queues, with how long each has been waiting)
2. **How is today going?** (jobs, crews, money in)
3. **Is anything wrong with the numbers?** (failed payments, disputes, low ratings)

Today it answers number 2 first and hides number 1 at the bottom of a long page. Several numbers are also wrong (section 3), which matters more than the layout.

---

## 2. How the page is built today

One long column, top to bottom:

| Order | Block | Data |
|---|---|---|
| 1 | Hero: greeting, date, range, buttons "Export report" and "Open bookings" | clock |
| 2 | Four KPI cards: Revenue, Bookings today, Active cleaners, Average rating | bookings, payments, cleaners |
| 3 | Revenue chart (65%) + Bookings by area (35%) | payments, bookings |
| 4 | Live bookings table (today) | bookings |
| 5 | Support tickets (3 rows) | `loadTickets()` on mount |
| 6 | Three queue cards in a row: Unassigned jobs, Balances overdue, Unconfirmed cash | bookings, cash |
| 7 | Customer feedback (5 rows) | `booking_feedback`, own query |

The design plan (`gabfix-admin-ui-optimization-plan.md`, Overview row) asked for a main column of 9 with a **sticky action rail of 3** beside it. The page was built with the queues at the bottom instead. The CSS for the planned layout (`.overview-layout`, `.overview-main`, `.rail`) still exists and is unused by this page.

---

## 3. Problems found

### 3.1 Numbers that are wrong or misleading

| # | Problem | Where | Effect |
|---|---|---|---|
| A1 | **Revenue counts every payment that is not `Failed`**, so `Pending` gateway attempts and `Refunded` rows are added in. The card says "paid jobs" and the chart says "Collected revenue". | `Overview.tsx` `revenueSeries`; statuses from `queries.ts` `statusLabel` | Revenue is overstated by pending money and by refunds (refund amounts are positive in the mapping; check that none are stored negative). |
| A2 | **"Active cleaners: N available · M on a job"** uses `cleaner.available`, which is `tech.active` (the technician account is switched on), not "free right now". "On a job" is simply the inactive accounts. | `queries.ts` line 622 | The card says nothing about who is actually working. |
| A3 | **Bookings today** repeats its own number in the sub-line ("N in the live queue") and counts cancelled jobs. | `Overview.tsx` | No information. |
| A4 | **Bookings by area counts every booking ever** ("jobs on record"), next to a chart that follows the date range. The insight sentence under it is fixed text, not computed. | `Overview.tsx` | The card ignores the range control and the sentence is decoration. |
| A5 | **Average rating** is the plain mean of technician ratings (all time, not weighted by jobs, not for the period). The feedback card below has a different average. | `Overview.tsx`, `GuestFeedbackCard.tsx` | Two ratings on one page that cannot agree. |
| A6 | The same rule is written three different ways. Unassigned jobs: Overview takes `Pending` or `Confirmed`, the bell takes `Confirmed` only. Cash overdue: Overview hard-codes 24 h, the bell and Cash page use the owner's setting `cashReminderHours`. Balances overdue includes jobs scheduled **today** ("due at service") and does not exclude cancelled bookings. | `Overview.tsx`, `notifications.ts`, `Cash.tsx` | Sidebar, bell and Overview disagree for the same queue. |
| A7 | `TODAY` is computed **once when the module loads** (`data.ts`). A tab left open overnight keeps showing yesterday as "today". It also uses the browser's time zone, while other code assumes `+03:00`. | `data.ts` line 14 | "Today" is wrong after midnight or on a laptop set to another zone. |

### 3.2 Buttons that do nothing

| # | Problem | Where |
|---|---|---|
| B1 | **"Send reminder" (balances) and "Send reminder" (cash) only show a toast** ("Reminder queued for …"). Nothing is sent, nothing is logged. No reminder function exists in `backend/supabase/functions/api/index.ts`. The Cash page shows the same kind of message (line 101; not checked whether it sends anything). | `Overview.tsx` |
| B2 | **"Export report"** only navigates to Reports. It exports nothing. | `Overview.tsx` |
| B3 | The row arrow in Live bookings (`Open BK-…`) only opens the Bookings **list**, not that booking. | `Overview.tsx` |

### 3.3 Layout and behaviour

| # | Problem |
|---|---|
| L1 | The action queues, the point of the page ("the queues that need a human"), are at the very bottom, below a table, tickets and two charts. |
| L2 | Live bookings says "newest first" but is not sorted, shows cancelled and completed jobs mixed in with open ones, and has no filter. A desk works a day in time order. |
| L3 | Tickets are loaded once when the page opens and never again, so live updates do not reach this card. It also counts only `open` tickets as "new" and treats `in_progress` (already answered) as "need attention". Chat messages (the Inbox) are not shown at all. |
| L4 | Loading the 3 ticket rows downloads **all profiles and all ticket messages** (same cost issue as `support.md` P1). |
| L5 | The queue lists are unbounded: every unassigned job and every overdue balance renders, with no "show 5 more". Only tickets are cut to 3. |
| L6 | No empty state for Live bookings, Unassigned jobs or Unconfirmed cash (an empty table header or a blank card). No loading state at all while the console loads. |
| L7 | The KPI cards never use the trend arrow the component supports. There is no comparison with the previous period, so no number says better or worse. |
| L8 | Every role sees the same page. The customer-support role sees revenue and cash even though the Cash page is hidden from it by `canViewPage`. |
| L9 | The page does not take `refreshKey` like the Support and Approvals pages, so it relies on the app-wide reload only. |

---

## 4. Features you may have missed

The console already holds data and queues that the Overview does not show. "In system" means the data is already loaded or counted somewhere (`nav-badges.ts`, `App.tsx`, notifications).

### 4.1 Work waiting for the desk (the action rail)

| Item | In system | On Overview now |
|---|---|---|
| **New support tickets** | `support_tickets` (3 rows shown, `open` only) | Partly |
| **New Inbox messages** (chats) | `support_conversations`, unread count in `nav-badges.ts` | No |
| **Bookings awaiting confirmation** (staff and sales bookings) | `nav-badges.ts` counts `requested` and `awaiting_confirmation` | No |
| **Cancellation requests** | `cancellation_requests`, `status = 'pending'` | No |
| **Quote requests to invoice** | `quotes`, `status = 'requested'` | No |
| **Inspections and addenda waiting** | `inspections`, `inspection_addenda` (live table list) | No |
| **Job costs awaiting approval** | `job_costs`, `status = 'submitted'` | No |
| **Cash handovers awaiting approval** | `pendingHandovers` already passed to `App.tsx` | No |
| **Cash disputes** | `cash.dispute`, bell already alerts on them | No |
| **Failed or pending payments** | `Payment.status` `Failed` and `Pending`; bell alerts on failed | No |
| **Jobs declined by a cleaner** | notification types `assignment_declined`, `cleaner_request` exist in the pipeline | No |
| **Low customer ratings** to follow up | `booking_feedback.rating` | Shows the last 5 comments only, no alert |
| Unassigned jobs | bookings | Yes (but only today and later, see A6) |
| Balances overdue | bookings | Yes |
| Unconfirmed cash | cash | Yes |

### 4.2 Running the day

| Item | Why it matters | Data |
|---|---|---|
| **Tomorrow's jobs** and which still need a crew | Crews are planned the evening before | bookings (`dateISO`) |
| **Cleaners today**: on a job, free, off | A desk assigns by who is free in the area | cleaners + today's bookings and crew (`Booking.crew`) |
| **Late jobs**: start time passed, status still `Confirmed` | The first sign a job has gone wrong | bookings `time` + status (check the format of `time`) |
| **Jobs in progress** and **done today** | "5 of 9 done" is the day's heartbeat | booking status |
| **Cancellations today** with count | Lost revenue signal | booking status |
| **Today's cash to collect** from cleaners | Money still in the field | cash, `amountDue` |
| **Revenue vs the previous period** | Gives the number a direction | payments |
| **Payment method split** (MTN, Airtel, card, cash) | Finance and cash exposure | `Payment.method` |

### 4.3 Nice to have

| Item | Note |
|---|---|
| **Latest activity** feed (last 8 events) | The bell already holds the rows (`inbox.rows`), no new query |
| **New customers** this week | `customers` already loaded |
| **Promos expiring soon or near their limit** | `Promo.expires`, `uses`, `limit` |
| **Targets** (daily jobs or revenue goal) | Needs a setting in `OperationsSettings`; only if the owner wants it |
| **Laundry orders and sales leads** | Tables `laundry_orders`, `sales_leads`, `sales_proposals` are in the realtime list, but the admin console has no page for them. Out of scope unless the desk should see them (decision 9). |

---

## 5. Proposed layout (1280 px and wider, designed at 1440)

```
┌ Hero ───────────────────────────────────────────────────────────────────────────┐
│ Saturday 19 December 2026                      [ Today ▾ ]  [Reports] [Open bookings] │
│ Good morning, Amina                                                            │
│ 4 jobs need a cleaner · 3 tickets and 5 messages are waiting                    │
└───────────────────────────────────────────────────────────────────────────────┘
  ┌ Revenue ─────┐ ┌ Jobs today ──┐ ┌ Cleaners ────┐ ┌ Money owed ──┐ ┌ Satisfaction ┐
  │ UGX 2.4M ▲12%│ │ 5 of 9 done  │ │ 6 on a job   │ │ UGX 640k     │ │ 4.6 ★        │
  │ vs prev 7d   │ │ 2 in progress│ │ 4 free · 2 off│ │ 3 balances   │ │ 18 reviews   │
  └──────────────┘ └──────────────┘ └──────────────┘ └──────────────┘ └──────────────┘
┌ Main (flexible) ───────────────────────────────┐ ┌ NEEDS YOU NOW (320 px, sticky) ──┐
│ Today's jobs   [Today|Tomorrow]                 │ │ ● New tickets            3  2h   │
│ [All][Needs cleaner][In progress][Done][Cancel] │ │ ● New Inbox messages     5  14m  │
│  09:00 Amina K. · Deep clean · Ntinda  ✓ Sam    │ │ ● Jobs need a cleaner    4       │
│  10:30 Brian O. · Sofa · Kira      ⚠ Late       │ │   BK-1183  Tomorrow 08:00 [Assign]│
│  …                                              │ │   BK-1190  Today 15:00    [Assign]│
│ ─────────────────────────────────────────────── │ │ ● Approvals              2       │
│ Revenue (range) + previous period line          │ │ ● Failed payments        1       │
│ ─────────────────────────────────────────────── │ │ ● Cash: 1 dispute · 2 handovers  │
│ Bookings by status │ Bookings by area (range)   │ │ ● Quotes to invoice      1       │
│ ─────────────────────────────────────────────── │ │ ● Job costs to approve   2       │
│ Cleaners today (on a job / free / off)          │ │ ● Low ratings            1       │
└─────────────────────────────────────────────────┘ └──────────────────────────────────┘
┌ Customer feedback ────────────────┐ ┌ Latest activity ──────────────────────────────┐
└───────────────────────────────────┘ └───────────────────────────────────────────────┘
```

### 5.1 Why this arrangement

- **Rail beside the content, always visible.** The 9 + 3 split from the design plan. The rail is `position: sticky` (top = `var(--topbar) + var(--space-6)`), so the desk sees the queues while scrolling jobs and charts. The existing `.overview-layout`, `.overview-main` and `.rail` styles are reused.
- **Hero sentence is computed**, so the first thing read is the state of the day: "4 jobs need a cleaner · 3 tickets and 5 messages are waiting". When nothing waits: "All caught up".
- **KPI band keeps its overlap with the hero** (theme requirement) and goes from four tiles to five, each with a real comparison or progress value.
- **Today's jobs moves up** to be the first block under the band, because it is the working list.

### 5.2 Hero

- Eyebrow: date only. The range moves out of the eyebrow into a `DateRangeSelect` in the hero actions (the shared component proposed in `topbar.md` 4.6). Overview is the one page confirmed to read the range, so it is the first user of that control.
- Buttons: **Open bookings** (primary) and **Reports** (secondary). "Export report" is renamed because it does not export (B2). If a one-click export is wanted, link to the specific Reports CSV instead of the Reports home.
- Subtitle replaced by the computed sentence above.

### 5.3 KPI band (five tiles)

| Tile | Value | Sub-line | Definition |
|---|---|---|---|
| Revenue | `compactUgx(total)` | `▲ 12% vs previous 7 days` (uses the existing `trend` props) | Sum of payments with status `Received`, minus `Refunded` rows, in the range. Pending and Failed are excluded (fixes A1). Previous period is the same number of days just before. |
| Jobs today | `5 of 9 done` | `2 in progress · 1 cancelled` | Completed / (all today excluding cancelled). Tile links to Today's jobs. |
| Cleaners | `6 on a job` | `4 free · 2 off` | On a job = crew member of a booking with status `In progress` today. Off = `available` false. Free = the rest (fixes A2). |
| Money owed | `UGX 640k` | `3 balances · 2 cash handovers` | Outstanding customer balances (non-cancelled, due) + cash still to be remitted. Hidden for the support role (5.8). |
| Satisfaction | `4.6 ★` | `18 reviews in 30 days` | Average of `booking_feedback` for the last 30 days. Replaces the all-time technician mean (fixes A5). The technician rating stays on the Cleaners page. |

Tiles at zero or with no data show a dash and a plain reason ("No reviews yet"), not `0.0`.

### 5.4 NEEDS YOU NOW (the action rail)

One card in the right rail, one row per queue. Each row: coloured dot, label, count, and the age of the oldest item. Clicking the row goes to the page with the matching filter. Rows with at most three items can expand to show them with a one-click action.

Order (customers waiting first, then jobs, then money, then paperwork):

| # | Row | Count rule | Oldest age | Goes to | Inline action |
|---|---|---|---|---|---|
| 1 | New tickets | tickets never opened or needing a reply (`support.md` 3 definitions) | first unanswered customer message | Support, Tickets, Needs reply | Open |
| 2 | New Inbox messages | chats whose last message is from the customer | same | Support, Inbox, Needs reply | Open |
| 3 | Jobs need a cleaner | status `Pending` or `Confirmed`, no crew, today or later; split "today" and "tomorrow" | time to start | Bookings, filter Needs cleaner | **Assign** (opens `AssignCleanerDialog`, already used here) |
| 4 | Approvals | bookings awaiting confirmation + cancellation requests | oldest request | Approvals | Open |
| 5 | Failed payments | `Failed` rows in the last 7 days | oldest | Payments, Failed | Open booking |
| 6 | Cash | disputes, handovers awaiting approval, unremitted past `cashReminderHours` | oldest | Cash, matching tab | Remind (only once reminders are real, 5.6) |
| 7 | Quotes to invoice | `quotes.status = 'requested'` | oldest | Quotes & inspections | Open |
| 8 | Job costs to approve | `job_costs.status = 'submitted'` | oldest | Costs | Open |
| 9 | Low ratings | feedback with rating 2 or less, last 7 days, not yet followed up | oldest | Customers or Booking drawer | Open |
| 10 | Declined by a cleaner | `assignment_declined`, `cleaner_request` notifications still unhandled | oldest | Bookings | Assign |

Rules:

- A row with count 0 collapses into one line at the bottom: "Nothing waiting: approvals, quotes, costs" so the rail stays short. If every row is 0 the whole card says "All clear".
- Age colour: neutral under 1 h, amber from 1 h, red past 24 h, always with the word ("overdue"), never colour alone. Same defaults as `support.md` 4.4 (confirm in decisions).
- **Single source of truth.** The counts and rules live in one module, `lib/desk-queues.ts`, used by this rail, the sidebar badges (`nav-badges.ts`) and the bell's "Needs attention" list (`notifications.ts`, `topbar.md` 4.3). That removes A6 for good.
- The old three cards (Unassigned, Balances overdue, Unconfirmed cash) and the Support tickets card are removed from the main column.

### 5.5 Today's jobs (main column, first block)

| Element | Spec |
|---|---|
| Title and toggle | `Today's jobs` with a **Today / Tomorrow** switch (tomorrow is the crew-planning view) |
| Tabs | All, Needs cleaner, In progress, Done, Cancelled, each with a count (reuse `.tab-row` and `.tab`, the tablist pattern from `admin-design.md`) |
| Sort | By start time, earliest first (fixes L2). Cancelled and Done sink to the bottom of All. |
| Row | Time, customer (phone as `tel:` link), service and hours, area, crew avatars, status chip, balance flag if money is due, total |
| Late marker | `Late` chip when the start time has passed and the status is still `Confirmed` (needs the format of `Booking.time` checked first) |
| Row click | Opens the booking drawer for **that** booking (focus hand-off from `topbar.md` 5.3), not the list (fixes B3) |
| Action | `Assign` where there is no crew (existing dialog) |
| Long lists | First 8 rows, then "Show all 14" |
| Empty | "No jobs today" with the next job date |

### 5.6 Reminders: make them real or remove them

| Option | What it takes |
|---|---|
| **Recommended: make them real** | New RPC `send_desk_reminder(kind, target_id)` (kinds `balance_due`, `cash_remittance`) that inserts a row in `notifications` for the customer or technician, so the existing push pipeline delivers it, writes to the audit log, and refuses a repeat within 12 hours. The button then shows the true outcome ("Reminder sent" or "Already reminded 3 h ago"). Check whether SMS can also carry it (`SMS_Implementation_Progress.md` is in the repo). |
| Interim | Hide the two buttons until the RPC exists. A toast that claims "Reminder queued" when nothing was sent is worse than no button. |

### 5.7 Other main-column blocks

- **Revenue.** Same chart, fixed definition (5.3), a faint second line for the previous period, a hover value, and a small payment-method split (MTN, Airtel, card, cash) under it. Chart needs a text summary for screen readers ("UGX 2.4M over 7 days, up 12%"); check what `RevenueChart` already exposes.
- **Bookings by status** (new, small) and **Bookings by area** side by side. Both follow the date range and say so in their sub-title ("Follows the range"). The fixed "Demand follows the areas…" sentence is replaced by a computed one ("Ntinda leads with 12 of 41 jobs") or removed (fixes A4).
- **Cleaners today.** Compact list: avatar, name, state (On BK-1183 · Ntinda / Free · Kira / Off), tap goes to the Cleaners page. Useful for assigning without leaving the Overview.
- **Customer feedback** stays, full width at the bottom left. It takes the same 30-day window as the satisfaction tile and flags low ratings in red with a word.
- **Latest activity** (bottom right): last 8 events from the notification rows already in memory. No new query.

### 5.8 Roles

Today all three roles (`admin`, `operations`, `support`) get the same page. Proposed:

| Block | Admin and operations | Support |
|---|---|---|
| KPI: Revenue, Money owed | shown | hidden |
| KPI: Jobs today, Cleaners, Satisfaction | shown | shown |
| Rail: Cash, Job costs, Quotes | shown | hidden (their pages are not in `canViewPage` for support) |
| Rail: tickets, Inbox, jobs, approvals, failed payments, low ratings | shown | shown (approvals only if the page is allowed) |
| Today's jobs, feedback | shown | shown |

The support role can already open Payments, so hiding revenue is a policy decision, not a security fix (see decisions). Server RLS remains the real gate.

### 5.9 Sizes

| Width | Behaviour |
|---|---|
| 1280 and up | Main + 320 px sticky rail |
| 1024 to 1279 (rail sidebar) | The rail moves **above** the main column as a full-width card with its rows in two columns; it is the priority, so it comes first. KPI band becomes 3 + 2 tiles. |
| Under 1024 | Out of scope; the app shows the viewport warning (`theme.css`). |

### 5.10 Loading, empty and error states

- Loading: skeleton tiles and rail rows while `loadingData` is true (pass it in; the page currently has no loading state).
- Error: each block fails on its own with "Could not load X. Retry"; one failing query (for example tickets) must not blank the page.
- Empty: every list has text ("No jobs today", "No approvals waiting"). The rail has an "All clear" state.

### 5.11 Accessibility

- Rail is a `ul` labelled "Needs your attention"; each row's accessible name includes the count and age ("3 new tickets, oldest 2 hours").
- Tabs follow the existing tablist pattern; Left, Right, Home and End move between tabs.
- Status uses chip text plus colour. Trend uses an arrow **and** the words "up" or "down".
- KPI tiles that link are real buttons or links with visible focus.

---

## 6. Data and code changes

### 6.1 Frontend

| File | Change |
|---|---|
| `pages/Overview.tsx` | Becomes a thin page: hero, band, grid |
| `pages/overview/OverviewHero.tsx` | Hero, computed sentence, `DateRangeSelect` |
| `pages/overview/KpiBand.tsx` | Five tiles |
| `pages/overview/NeedsYouRail.tsx` | Rail rows, expand, All clear |
| `pages/overview/TodaysJobs.tsx` | Tabs, Today/Tomorrow, rows, Late chip |
| `pages/overview/CleanersToday.tsx` | Crew state list |
| `pages/overview/RevenuePanel.tsx`, `DemandPanel.tsx` | Chart with previous period; status and area breakdowns |
| `pages/overview/ActivityFeed.tsx` | Latest 8 events (phase 3) |
| `lib/desk-queues.ts` | Pure selectors for every rail row, shared with `nav-badges.ts` and `notifications.ts` |
| `lib/overview-metrics.ts` | Revenue, previous period, jobs today, busy cleaners, status counts. Pure and unit tested. |
| `lib/useToday.ts` | Hook that returns today's date in `Africa/Kampala` and ticks over at midnight and when the tab becomes visible again (fixes A7). Replace the module constant `TODAY` where pages read it. |
| `lib/nav-badges.ts` | Return `{ count, oldestAt }` per queue instead of a bare number, so the rail can show ages without another query. App state already holds it (`navBadges`), so the Overview receives it as a prop. |
| `lib/live.ts` | Add `cancellation_requests` and `booking_feedback` (not in the realtime list I read) and the ticket tables from `support.md` 5.2 |
| `App.tsx` | Pass `refreshKey={liveTick}`, `loading`, `queues`, `role`, and the `focus` hand-off to Overview |
| `components/ui.tsx` | `DateRangeSelect` (shared with `topbar.md`) |
| `styles.css` / `theme.css` | Reuse `.overview-layout` (grid `1fr 320px`), `.overview-main`, `.rail`, `.tab-row`; add `.needs-row`, `.needs-age`, `.needs-age-warn`, `.needs-age-late`, `.jobs-row-late`, `.cleaner-state` using existing tokens only |

### 6.2 Backend

| Change | Detail |
|---|---|
| `send_desk_reminder(kind, target_id)` RPC | Section 5.6. Audited, rate limited, desk only (`is_desk()`). |
| Optional `desk_queue_summary()` RPC | One call returning `{ queue, count, oldest_at }` for tickets, chats, approvals, quotes, costs, handovers, disputes, failed payments. It replaces the seven separate counts in `loadNavBadges` and the "download everything" ticket load on the Overview. |
| Realtime publication | Add `cancellation_requests` and `booking_feedback` (with `replica identity full`, same pattern as `20261125202000_realtime_publication.sql`) |
| Feedback follow-up flag | For the Low ratings row to clear, `booking_feedback` needs a `followed_up_at` column (or reuse an existing field if one exists; not checked) |
| Settings | Optional: `overdue_after_hours` for queue ages, next to `cash_reminder_hours`, so the thresholds are not hard-coded |

---

## 7. Impact on the four apps

| App | Impact |
|---|---|
| **Admin web** | Everything above. |
| **Backend** | Reminder RPC, optional queue summary RPC, realtime publication for two tables, optional feedback follow-up column and an overdue-hours setting. |
| **Client app** | New notification type `balance_due` reminder from the desk. Check that the client's notification list and push handler show an unknown type with its title and body rather than dropping it. No other change. |
| **ERP app** | New notification type `cash_remittance` reminder for technicians. Same check on the technician side. The ERP support screen is unaffected. Its "waiting" rule (last message not mine) already matches the Needs-reply definition used by the rail. |

Order of dependency: phase 1 needs no backend work. The rail's extra queues (phase 2) need only the existing tables. Reminders and the queue summary RPC (phase 3) need backend first, then regenerated types.

---

## 8. Test plan

Unit tests (new, pure functions):

| Case | Expectation |
|---|---|
| Revenue | `Pending`, `Failed` excluded; `Refunded` subtracted; previous period is the same length |
| Cleaners | A crew member of an `In progress` booking today is "on a job"; inactive accounts are "off" |
| Unassigned | Same result from `desk-queues`, the bell and the sidebar for one data set |
| Balances overdue | Excludes cancelled and jobs scheduled today |
| Cash overdue | Uses `cashReminderHours`, not 24 |
| `useToday` | Rolls over at midnight in `Africa/Kampala` (fake clock) |

Playwright (the existing `admin-smoke.spec.ts` has no Overview checks):

| Case | Expectation |
|---|---|
| Rail is visible without scrolling at 1440 and 1280 | Yes; sticky while the page scrolls |
| Counts match | Rail row, sidebar badge and the target page filter agree |
| Click a row | Opens the right page with the right filter |
| Assign from the rail | Dialog opens, assignment updates the rail and jobs list without reload |
| Live update | A new ticket or booking from another session changes the hero sentence, tile and rail |
| Today / Tomorrow | Switch changes list and counts |
| Roles | Support user does not see revenue, money owed, cash, costs, quotes |
| States | Skeleton while loading, per-block error with Retry, All clear, empty lists |
| 1024 to 1279 | Rail sits above the main column; no overflow |
| Reminder | Real send logs an audit row; a second press within 12 h is refused with a clear message |
| Keyboard | Tabs arrow keys; rail rows reachable and named |

---

## 9. Rollout

| Phase | Content | Backend |
|---|---|---|
| 1. Make the numbers true | Revenue definition, cleaner tile definition, one rule for unassigned and cash overdue (setting-based), balances rule, `useToday` and Kampala time zone, Today's jobs sorted by time with status tabs and the booking opening on row click, tickets and feedback refresh on live ticks, empty states, area card follows the range, fixed insight text removed, "Export report" renamed, fake reminder buttons hidden | None |
| 2. Relayout | Main + sticky rail, computed hero sentence, five-tile KPI band with previous-period trend, the full Needs-you-now list (new queues from 4.1), Tomorrow toggle, Cleaners today, loading and error states, role views, shared `desk-queues.ts` | None (reads existing tables) |
| 3. Real actions and polish | Reminder RPC and buttons, `desk_queue_summary()` RPC, Low ratings follow-up, Latest activity, payment-method split, realtime additions | Yes |
| 4. Optional | Targets, promos expiring, new customers, laundry and sales cards (only if the desk should see them) | Maybe |

Phase 1 alone fixes A1 to A7, B1 to B3, L2, L3, L5 and L6.

---

## 10. Decisions to confirm

1. **Revenue definition**: only settled payments (`Received`), refunds subtracted. Pending money shown separately. Agree?
2. **Page order**: rail on the right, Today's jobs first in the main column. The design plan already asked for this; confirm it is still wanted.
3. **Queue order and thresholds** in the Needs-you-now list (customers first, then jobs, then money, then paperwork; 1 h amber, 24 h overdue).
4. **Tomorrow toggle** in Today's jobs: yes or no?
5. **Satisfaction tile** from customer feedback (30 days) replacing the all-time technician rating?
6. **Support role**: hide revenue, money owed, cash, costs and quotes from its Overview? (It can already open Payments.)
7. **Reminders**: real notification (recommended) or hidden until later. Which channel: push only, or SMS as well?
8. **Low-rating threshold** (2 stars or less) and who clears the follow-up.
9. **Laundry orders and sales leads**: they have tables and realtime but no console page. Should they appear on the Overview, get their own pages, or stay out of the admin console?
10. **Targets** (daily jobs or revenue goal): wanted, and who sets them (owner in Settings)?

---

## 11. Implementation progress (in-file tracker)

**Last updated:** 2026-12-19.

| Phase / item | Status | Evidence | Notes |
|---|---|---|---|
| Phase 1: make numbers true (revenue definition, cleaner tile, useToday/Kampala, bookings today excluding cancelled, area follows range, computed insight, sorted by time, empty states, fake reminder buttons removed, "Export report" renamed) | Done (code + build) | `admin-web` `npm run build` passes; `lib/useToday.ts` added | Browser pass pending; rating tile still uses technician mean (feedback data not wired) |
| Phase 2: relayout (main + sticky rail, hero sentence, five-tile KPI, Needs-you-now list, Tomorrow toggle, Cleaners today, loading/error states, role views, desk-queues module) | In progress (code + build) | `npm run build` passes | Layout, hero sentence, 5 tiles, rail, Today/Tomorrow toggle, Cleaners today, loading, role views, `lib/desk-queues.ts` (single source for queue rules/counts/oldest age) done; desk-queues wired into rail + hero sentence; notifications.ts aligned to the same unassigned rule; date range moved into Overview hero; settings passed in; satisfaction uses 30-day booking_feedback average; per-block retry added for tickets and feedback |
| Phase 3: real actions and polish (reminder RPC, desk_queue_summary RPC, low ratings follow-up, latest activity, payment-method split, realtime additions) | In progress (code + build) | `npm run build` passes | Payment-method split added under Revenue chart (Received payments in range); latest activity feed added to Overview main column (last 8 server events); `cancellation_requests` and `booking_feedback` added to realtime publication + live.ts; **low ratings follow-up shipped**: `followed_up_at`/`followed_up_by` columns + desk update policy (migration `20261219120000`), GuestFeedbackCard flags ratings ≤ 2 and offers Follow up, Overview rail row + 7-day count. Reminder RPC and desk_queue_summary RPC still pending (backend) |
| Phase 4: optional (targets, promos expiring, new customers, laundry/sales) | Not started | — | Decision pending |

### Files changed for this pass

- `admin-web/src/lib/useToday.ts` (new)
- `admin-web/src/lib/desk-queues.ts` (new: single source for desk queue rows)
- `admin-web/src/pages/Overview.tsx` (number fixes, sorted jobs, empty states, reminders hidden, desk-queues wired into rail + hero sentence, date range moved into hero, settings prop)
- `admin-web/src/lib/notifications.ts` (unassigned rule aligned to Pending or Confirmed)
- `admin-web/src/App.tsx` (focus hand-off state, settings + focus + onOpenBooking passed to Overview; onDateRange passed)

