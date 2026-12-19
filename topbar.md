# Top bar: fixing the design and layout (admin web app)

Status: proposal, ready to build
Scope: `admin-web/src/components/Topbar.tsx` and its styles, plus the small data and routing changes it needs
Based on: reading `components/Topbar.tsx`, `components/Sidebar.tsx`, `App.tsx` (how the bar is wired), `lib/notifications.ts`, `lib/notifications-inbox.ts`, `lib/notification-routes.ts`, `lib/live.ts`, `styles.css` (top bar block), `styles/theme.css` and `styles/tokens.css`. The app was not run; findings come from the code. Companion to `support.md` (ticket and chat deep links from the bell are shared with section 5.4 there).

---

## 1. Goal

The top bar sits on every page, so it should do four jobs well and nothing else:

1. **Find anything fast** (global search that opens the actual record).
2. **Tell me what happened and what needs me** (one clear notification bell).
3. **Tell me if the screen is stale** (live status, only loud when something is wrong).
4. **Account** (who I am, settings, sign out).

It should look the same on every page, use the design tokens, and work from the keyboard.

---

## 2. How the bar works today

Left to right on a 1280 px or wider screen:

| Zone | Element | Notes |
|---|---|---|
| Left | Breadcrumb `Operations › <page>` | Static text. Hidden below 1100 px. |
| Left | Global search (about 420 px) | Searches bookings, customers, cleaners already loaded in the browser. Shows `⌘ K`. |
| Right | Live pill (`Live`, `Connecting`, `Manual refresh`) | 30 px tall. |
| Right | Date range select | Only on Overview, Bookings, Payments, Costs, Reports (`DATE_RANGE_PAGES` in `App.tsx`). |
| Right | Bell | Red number for server alerts, yellow dot for "needs attention". One popover with two lists. |
| Right | Account button (avatar, name, role) | Menu holds the email and **Sign out** only. |

The component takes 21 props and holds all four behaviours in one 400 line file.

---

## 3. Problems found

### Notifications (the biggest area)

| # | Problem | Where |
|---|---|---|
| N1 | Two notification systems share one bell with two counters. Server alerts (persisted, red number) and "Needs attention" alerts (derived from loaded data, yellow dot). The aria-label reads "N unread, M need attention". People cannot tell what each means. | `Topbar.tsx`, `lib/notifications.ts` |
| N2 | Clicking a **Needs attention** item only marks it read. It does not open the page that fixes it, because `DeskNotification` has no target page. | `Topbar.tsx`, `lib/notifications.ts` |
| N3 | The "read" state of Needs attention items lives in React state (`readNotifications` in `App.tsx`). It is lost on every reload, so hidden alerts come back. | `App.tsx` line 176 |
| N4 | Clicking a server alert navigates but **leaves the popover open**. | `Topbar.tsx` |
| N5 | The server alert list shows unread items only, at most 8, with no "see all". Once read, an alert is gone from the bar. The inbox hook loads 50 rows, and CSS for read items (`.notification-item.read`) exists, but nothing uses it. | `Topbar.tsx`, `notifications-inbox.ts` |
| N6 | The Needs attention list has **no height limit** (only the server list has `max-height: 280px`), so the popover can grow past the screen. | `styles.css` `.notification-list` |
| N7 | The push-notification card is always rendered inside the popover, taking space even after push is enabled (to verify in `WebPushCard`). | `Topbar.tsx` |
| N8 | The badge uses z-index 9999 and 9998 to stay visible, shows the raw number with no `99+` cap (the sidebar badge does cap), and its border is a hard-coded `#fff`. | `styles.css` |
| N9 | All rows look the same: a 7 px dot and text. No icon for booking, payment, support, cash or cost. | `Topbar.tsx` |

### Search

| # | Problem | Where |
|---|---|---|
| S1 | Choosing a result only opens the **page** (`onNavigate(result.page)`). Searching a booking ID lands on the Bookings list, not on that booking. | `Topbar.tsx` |
| S2 | No Up/Down arrows. `aria-selected` is always true for the first item, and Enter only ever opens the first result. The popover is `role="listbox"` but a keyboard user cannot move in it. | `Topbar.tsx` |
| S3 | Scope is bookings, customers, cleaners only. Tickets (`GBT-` references), chats, quotes and payments cannot be found. Limits are 3, 2 and 2 results, with no group headings. | `Topbar.tsx` |
| S4 | The hint always says `⌘ K`. The handler accepts Ctrl as well, but most desk machines are Windows. | `Topbar.tsx` |
| S5 | The placeholder lists "bookings, cleaners, customers", but the results order is bookings, customers, cleaners. | `Topbar.tsx` |

### Layout and consistency

| # | Problem | Where |
|---|---|---|
| L1 | The breadcrumb says `Operations › Page`, but every page already has a `PageHeader` with the same title and there are no sub-pages. It adds nothing, and the word "Operations" never changes. | `Topbar.tsx` |
| L2 | Page labels exist in three places and disagree: the sidebar says **Team** and **Catalogue**, the top bar says **Team access** and **Service catalogue**. `pageLabel` in `Topbar.tsx` duplicates `pageTitles` in `App.tsx`. | `Topbar.tsx`, `Sidebar.tsx`, `App.tsx` |
| L3 | The date range select appears and disappears with the page, so the bar changes shape between pages. It is a page filter placed in a global bar. Only Overview was verified to read it. | `Topbar.tsx`, `App.tsx` |
| L4 | The live status is shown twice (top bar pill and sidebar footer). The pill's offline text says "press Reload to refresh" but the bar has no reload control, and the explanation is hover-only (`title`), so keyboard and touch users never see it. | `Topbar.tsx`, `Sidebar.tsx` |
| L5 | Control heights do not match: search, bell, date range and account are 40 px, the live pill is 30 px. | `styles.css`, `theme.css` |
| L6 | The identity appears twice: in the sidebar footer (`sidebar-user`) and in the top bar. The account menu has only **Sign out**, with no link to Settings. | `Sidebar.tsx`, `Topbar.tsx` |
| L7 | `.topbar` is defined twice. `styles.css` says `min-height: 68px; padding: 10px 32px`, `theme.css` overrides with `height: 64px` through the `--topbar` token. Both blocks stay in the code, so edits to the first one silently do nothing. | `styles.css`, `theme.css` |

### Accessibility

| # | Problem |
|---|---|
| A1 | Escape closes only the search. The bell popover and the account menu ignore Escape, and focus does not return to the button. |
| A2 | The account menu has `role="menu"` but no arrow-key handling. The bell popover has no `role="dialog"` or `aria-haspopup`. |
| A3 | The live status is conveyed by a coloured dot and a hover tooltip only. |

### Dead code

| # | Item |
|---|---|
| D1 | Below 1024 px `theme.css` hides the whole app and shows `.viewport-warning`. So the top bar rules for 840 px and 620 px (wrap, fixed popovers, `.mobile-menu`) can never apply. No component renders `.mobile-menu`, `.sidebar-open`, `.sidebar-scrim` or `.sidebar-close`. |
| D2 | `.admin-identity` and its media rules are unused. Nothing renders that class any more (the identity menu replaced it). |

---

## 4. Proposed layout

### 4.1 Desktop (1280 px and wider)

```
┌──────────────────────────────────────────────────────────────────────────────────┐
│ 🔍 Search bookings, customers, cleaners, tickets…   Ctrl K        ●   🔔 5   (AK) Amina ▾ │
└──────────────────────────────────────────────────────────────────────────────────┘
  64 px high · white · bottom border · same on every page
```

| Zone | Element | Change |
|---|---|---|
| Left | Global search, wider (up to 520 px) | Opens records, arrow keys, more scope, platform shortcut hint |
| Left | ~~Breadcrumb~~ | Removed (L1) |
| Right | Live status | Dot only when live; dot plus text and a Refresh action when not (4.5) |
| Right | ~~Date range~~ | Moves into the page header of the five report-style pages (4.6) |
| Right | Bell | One badge, tabs, icons, working links (4.3) |
| Right | Account menu | Name, email, role, Settings, Notification settings, Sign out (4.4) |

Spacing and size use the existing tokens only:

| Property | Value |
|---|---|
| Height | `var(--topbar)` (64 px) |
| Horizontal padding | `var(--space-8)` at 1280 and up, `var(--space-6)` from 1024 to 1279 |
| Gap between controls | `var(--space-3)` |
| Control height | `var(--control)` (40 px) for search, bell, account; `var(--control-sm)` (32 px) for live status |
| Radius | `var(--r-input)` for controls, `var(--r-tile)` for popovers |
| Popover shadow | `var(--shadow-popover)` |
| Bar z-index | `var(--z-header)`; popovers live inside the bar, so no 9998 or 9999 hacks |
| Text sizes | 14 px for titles and names, 12 px for secondary text and the shortcut hint (the theme's 12 px floor) |

### 4.2 Global search

Behaviour:

1. **Combobox pattern.** Input gets `role="combobox"`, `aria-expanded`, `aria-controls` and `aria-activedescendant`. Up and Down move the highlighted result, Enter opens it, Escape closes the list (a second Escape clears the text). `Ctrl K` or `⌘ K` focuses the input from anywhere.
2. **Results open the record**, not the page (fixes S1):

| Result | Opens |
|---|---|
| Booking | Bookings page with the booking details drawer open for that booking |
| Customer | Customers page with that customer's modal open |
| Cleaner | Cleaners page with that cleaner selected |
| Ticket (`GBT-…`) | Support, Tickets tab, that ticket selected (needs `support.md` 5.4) |
| Chat | Support, Inbox tab, that thread selected |

   This needs one generic focus hand-off in `App.tsx`, `focus: { page, id } | null`, generalising the `supportFocus` that already exists for chats. Each page consumes it once and calls `onFocusHandled`, the same pattern as `SupportPage`.
3. **Grouped results** with small headings: Bookings, Customers, Cleaners, Tickets and chats. Limits become 4, 3, 3, 3. Each row keeps the icon, a bold label and a one-line detail.
4. **Scope.** Phase 1 searches what is already in memory (bookings, customers, cleaners). Tickets and chats are added when their lists are available to the bar (phase 3), either by passing them in or, preferred, through one small server search function (section 5.5).
5. **Hint and placeholder.** Hint shows `Ctrl K` on Windows and Linux and `⌘ K` on Mac (`navigator.platform` or `userAgentData`). Placeholder: "Search bookings, customers, cleaners, tickets" (same order as the groups).
6. **Empty field on focus** (optional, phase 4): show "Jump to" with the five or six most used pages, so the bar doubles as quick navigation.
7. Minimum query length stays 1 for in-memory search.

### 4.3 Notification bell

Make the two ideas explicit instead of mixing them:

| Idea | Meaning | Source | Badge |
|---|---|---|---|
| **Alerts** | Something happened | Server `notifications` table, persisted read state | Red number (cap at `99+`) |
| **Needs attention** | Something is waiting for a decision right now | Derived in the browser (`buildDeskNotifications`) | Yellow dot, only when there are no unread alerts |

The sidebar badges stay as they are: they count **work waiting** per queue. The bell counts **events**. The popover footer says so in one line.

Popover (width 380 px, maximum height `min(560px, 100vh - 96px)`, list scrolls inside):

```
┌ Notifications ─────────────────── Mark all read ┐
│  [ Unread 5 ] [ All ]                           │
│ ─ Needs attention ──────────────── 3 · Hide all ─│
│  ⚠  2 jobs still unassigned                  →  │
│  ⚠  Cash from 12 Dec not handed over         →  │
│ ─ Alerts ───────────────────────────────────────│
│  💬 New support ticket · GBT-4F2A1C     5 min   │
│     Cleaner did not arrive…                  ●  │
│  ▣  New booking BK-1183                 14:05   │
│     Deep clean · Ntinda                      ●  │
│  …                                              │
│ ─────────────────────────────────────────────── │
│  Turn on desktop alerts  [Enable]   (only if off)│
│  Notification settings  ›                       │
└─────────────────────────────────────────────────┘
```

Rules:

1. **Tabs `Unread` and `All`.** Unread is today's list. All shows the 50 rows the hook already loads, with read items dimmed using the existing `.notification-item.read` and `.notification-mark.read` styles. A line says "Showing the latest 50" (fixes N5).
2. **Every row is a link.** Clicking an alert: mark it read, close the popover, go to the page and focus the record (fixes N4). Clicking a Needs attention row: go to the page that fixes it and hide it for the session (fixes N2).
3. **Needs attention gets a target.** Add `page: PageId` (and optionally `focus`) to `DeskNotification` in `lib/notifications.ts`. Examples: unassigned jobs go to Bookings, failed payment to Payments, cash overdue to Cash, pending handovers to Cash.
4. **Session hiding stays** for derived alerts, but the button reads "Hide for now" instead of "Clear", and the text says they return if the problem is still there. Persisting this is not worth it: the alert is a state, and it should reappear while the state is true (N3 becomes an intended behaviour, written down).
5. **Type icon** per row from `data.type` or `type` prefix, using icons the app already has:

| Type prefix | Icon |
|---|---|
| `support`, `chat` | `messages` |
| `booking`, `assignment`, `quote`, `inspection` | `bookings` |
| `payment` | `payments` |
| `cash` | `cash` |
| `job_cost` | `spark` |
| other | `bell` |

6. **Time.** Under one hour: `5 min ago`. Same day: `14:05`. Earlier: `12 Dec`. Extend the existing `inboxTime`.
7. **Body text** clamps to two lines; the title is bold when unread.
8. **Push card** shows only when desktop alerts are not enabled. If `WebPushCard compact` already renders nothing once enabled, no change is needed; if it renders a status row, hide it after enabling (N7). To verify in that component.
9. **Badge.** `position: relative` on the button, badge placed inside the button, `min-width: 18px`, `99+` cap, border `var(--surface)`. Remove the z-index values (N8).
10. **Accessibility.** Button: `aria-haspopup="dialog"`, `aria-expanded`, `aria-controls`. Popover: `role="dialog"`, `aria-label="Notifications"`. Escape closes and returns focus to the bell. Tab cycles within the list and footer. New items are announced through the existing toast, so the bell itself does not need a live region.
11. **Support tie-in.** Ticket alerts already carry `ticketId`; chat alerts must carry `conversationId` (check the trigger payload, see `support.md` 5.4). Both open the exact thread.

### 4.4 Account menu

Button: avatar, first name and role label, chevron. From 1024 to 1279 px (rail sidebar) show avatar and chevron only.

Menu (width 260 px):

```
┌────────────────────────────┐
│ Amina K.                   │
│ amina@gabfix.ug            │
│ [ Customer relations ]     │
├────────────────────────────┤
│ ⚙  Settings                │   only if canViewPage('settings')
│ 🔔 Notification settings   │
├────────────────────────────┤
│ ⎋  Sign out                │
└────────────────────────────┘
```

- Arrow keys move between items, Home and End jump, Escape closes and returns focus to the button.
- Remove the duplicate identity block from the sidebar footer (`sidebar-user`) so the person appears once. The sidebar keeps its realtime status footer. This touches `Sidebar.tsx`; see decisions (section 10).

### 4.5 Live status

| State | Shown in the bar | Action |
|---|---|---|
| Live | 8 px green dot, no text (screen-reader text "Realtime connected") | none |
| Connecting | amber dot + "Connecting…" | none |
| Offline | red dot + "Offline · Refresh" as a **button** | Calls the same `refresh()` the page Reload buttons use (`App.tsx`) |

- The text is visible, not only a tooltip (L4, A3). The pill sits in a `role="status"` region so changes are announced politely.
- Height is `var(--control-sm)` and the box does not move when text appears, because it sits at the right edge of the bar's left-of-bell group.
- The sidebar footer remains the always-on indicator, so the same fact is no longer shown twice in the same state.

### 4.6 Date range

Recommended: move it out of the global bar and into the `PageHeader` actions of the five pages that use it (Overview, Bookings, Payments, Costs, Reports), as a shared `DateRangeSelect` component in `components/ui.tsx`. The top bar is then identical on every page and the filter sits next to the content it changes.

- State stays in `App.tsx` (`dateRange`), passed to those pages, which already receive `dateRange` in at least one case (`App.tsx` line 637).
- **Check first** which pages truly read it. Only Overview was confirmed (`windowDays`). A filter shown on a page that ignores it is misleading, so any page that does not read it should either use it or drop the control.
- Fallback if you prefer to keep it in the bar: keep the slot reserved on all pages (render it disabled and hidden rather than unmounting), prefix it with the word "Range", and keep the same position so nothing shifts.

### 4.7 Breadcrumb and page names

- Remove the breadcrumb (L1). The page title is already in the page header and in `document.title`.
- Create one `lib/pages.ts` with `PAGE_LABELS` (full name) and, where needed, `NAV_LABELS` (short sidebar name). `Topbar` no longer needs it; `Sidebar` and `App.tsx` read from it. Resolve the mismatches deliberately:

| Page id | Sidebar today | Top bar today | Proposed single label |
|---|---|---|---|
| `team` | Team | Team access | Team access (page title), "Team" in the sidebar |
| `catalogue` | Catalogue | Service catalogue | Service catalogue (page title), "Catalogue" in the sidebar |
| others | same | same | no change |

### 4.8 Screen sizes

| Width | Behaviour |
|---|---|
| 1280 and up | Full bar as drawn above |
| 1024 to 1279 | Rail sidebar. Search shrinks (minimum 240 px). Account shows avatar and chevron. Live status and bell unchanged. |
| Under 1024 | Out of scope: the app already hides itself and shows the viewport warning (`theme.css`). Phones and tablets are a separate project that would need a menu button first. |

---

## 5. Required changes

### 5.1 Component split

`Topbar.tsx` becomes a thin shell. Props are grouped into four objects instead of 21 loose ones.

| File | Role |
|---|---|
| `components/topbar/Topbar.tsx` | Shell: layout, renders the four parts. Props: `search`, `notifications`, `live`, `account` |
| `components/topbar/GlobalSearch.tsx` | Combobox, groups, keyboard, shortcut hint |
| `components/topbar/useGlobalSearch.ts` | Builds grouped results from bookings, customers, cleaners (and tickets later); pure and testable |
| `components/topbar/NotificationBell.tsx` | Badge, popover, tabs, rows, footer |
| `components/topbar/AccountMenu.tsx` | Identity button and menu |
| `components/topbar/LiveStatus.tsx` | Status dot, text and Refresh |
| `components/topbar/usePopover.ts` | Shared outside-click, Escape, focus return, ids, open and close |
| `lib/pages.ts` | `PAGE_LABELS`, `NAV_LABELS` |
| `lib/notification-routes.ts` | Extend `pageForNotification` to return `{ page, focus? }` |
| `lib/notifications.ts` | `DeskNotification` gains `page` (and optional `focus`) |
| `lib/format.ts` | Add `relativeTime()` (or extend `inboxTime`) |
| `components/ui.tsx` | New `DateRangeSelect` |

Keep `export type DateRange` available from the old path (re-export) so imports do not break during the move.

### 5.2 CSS

- Put the final top bar rules in one block in `theme.css` (it loads last and already wins). Delete the duplicate `.topbar`, `.crumb`, `.global-search`, `.date-range`, `.icon-btn`, `.notification-*` overrides from `styles.css` only after confirming `theme.css` covers each property, to avoid a visual regression (L7).
- Delete dead rules (D1, D2): `.admin-identity*`, `.mobile-menu`, and the top bar entries inside the 840 px and 620 px media queries. Leave the sidebar drawer rules for the sidebar owner to decide.
- Replace `z-index: 9999` and `9998` (N8), hard-coded `#fff` borders and the `#1976d2` info colour with tokens (`--surface`, an info token if one exists, otherwise add one to `tokens.css`).
- New classes: `.topbar-group`, `.search-group-label`, `.search-result-active`, `.bell-tabs`, `.bell-section-head`, `.notification-icon`, `.live-status`, `.live-status-action`, `.account-menu-role`. All use existing tokens.

### 5.3 Data and routing

| Change | Detail |
|---|---|
| `focus` hand-off in `App.tsx` | `focus: { page: PageId; id: string } | null`, set by search and by notifications, consumed by the target page. `supportFocus` becomes one case of it (and gains a ticket case per `support.md`). |
| `pageForNotification` | Returns `{ page, focus }`. Reads `ticketId`, `conversationId`, `bookingId`, `costId`, `disputeId`, `inspectionId` from `data` where present. Falls back to page-only when no id exists. |
| Notification payloads | Booking, payment, cash and cost alerts need their record id in `data` for deep links. Ticket alerts already have `ticketId`. Check the triggers in `20261215130000_notifications_pipeline_phase2.sql` for the rest and add ids where missing. |
| Needs attention | `buildDeskNotifications` adds `page` to every alert it creates. |

### 5.4 Behaviour summary (acceptance reading)

1. The bar looks the same on every page. Nothing appears or disappears when navigating.
2. Typing a booking ID and pressing Enter opens that booking, not just the list.
3. Up and Down move through results; Escape closes; focus returns to the input.
4. The bell shows one number. Opening an alert closes the popover and lands on the exact record, and the alert becomes read.
5. A needs-attention row takes you to the page that fixes it.
6. A read alert is still visible under the **All** tab, dimmed.
7. Losing the realtime connection shows visible text and a Refresh button within a few seconds, and it recovers on its own.
8. The account menu shows name, email, role, Settings and Sign out, and works with the keyboard.

### 5.5 Backend (optional, phase 4)

For tickets and chats in search without loading every row into the browser, add one RPC, for example `console_search(p_term text)`, that returns at most a few rows each from tickets (reference, subject, customer name), chats (customer name), quotes and payments (reference). The browser debounces calls by about 250 ms. RLS stays as is (`is_desk()`).

---

## 6. Impact on the four apps

| App | Impact |
|---|---|
| **Admin web** | All of the above. |
| **Backend** | None for phases 1 to 3 except making sure notification payloads carry record ids (booking, payment, cash, cost, chat). Optional `console_search` RPC in phase 4. |
| **Client app** | None. |
| **ERP app** | None. It has its own support screen and navigation. The shared definitions (which alert opens which record) can be reused later if the ERP app gets a notification centre. |

Dependency on `support.md`: ticket and chat deep links (section 4.3 here, 5.4 there) are the same change. Build them once.

---

## 7. Test plan

Playwright (the existing `admin-smoke.spec.ts` has no top bar cases) plus unit tests for the pure helpers.

| Case | Expectation |
|---|---|
| Bar is stable | Same elements and positions on Overview, Support and Settings |
| Search by booking ID | Result opens the booking drawer |
| Search keyboard | Up, Down, Enter, Escape; `aria-activedescendant` follows |
| Shortcut | `Ctrl K` focuses search on Windows and Linux; hint text matches the platform |
| Bell, unread | Shows count, `99+` above 99, popover list scrolls inside the height limit |
| Bell, click an alert | Popover closes, correct page and record open, alert marked read |
| Bell, All tab | Read alerts visible and dimmed; "latest 50" note shown |
| Needs attention | Click navigates to the target page |
| Escape | Closes bell and account menu; focus returns to the trigger |
| Account menu | Arrow keys work; Settings hidden for roles that cannot see it |
| Live offline | Throttle the socket: visible "Offline · Refresh" button, which reloads |
| Width 1024 and 1279 | No overflow; account shows avatar only |
| Dead CSS removal | Visual snapshot before and after shows no change at 1280 and 1440 |
| Unit | `useGlobalSearch` grouping and limits; `relativeTime`; `pageForNotification` mapping for each type |

---

## 8. Rollout

| Phase | Content | Risk |
|---|---|---|
| 1. Bug fixes in place | Close popover on click, Escape on all popovers, height limit on the attention list, `99+`, z-index hacks and hard-coded colours removed, platform shortcut hint, placeholder order, Needs attention rows navigate, delete dead CSS, single page-label source | Low |
| 2. Layout | Remove breadcrumb, date range into page headers, live status states with Refresh, account menu contents, component split, remove the sidebar identity block | Medium (touches five page headers and the sidebar) |
| 3. Search and notifications that open records | `focus` hand-off, grouped results, tickets and chats, bell tabs and icons, push card only when off, payload ids | Medium |
| 4. Optional | `console_search` RPC, "Jump to" list, category filter chips in the bell | Low |

Phase 1 alone fixes N2, N4, N6, N8, S4, S5, L2, L7, A1 and D1 to D2.

---

## 9. Out of scope

- A phone or tablet layout below 1024 px (needs a hamburger button and a different shell).
- Changing which events create notifications (that is the notifications pipeline in the backend).
- Changing the sidebar structure or its badge counts (see `support.md` for the Support badge).

---

## 10. Decisions to confirm

1. **Remove the breadcrumb.** It repeats the page title. Agree?
2. **Move the date range into page headers.** Recommended, but it touches five pages. First confirm which of them really use it.
3. **Remove the identity block from the sidebar footer** so the person appears once, in the top bar.
4. **Needs attention stays inside the bell**, with working links. The alternative is to drop it and rely on the sidebar badges, which already show the same queues.
5. **Hiding a needs-attention row is temporary** (until reload or until the state changes). Is that acceptable, or should it be remembered across reloads?
6. **Search scope for phase 3.** Tickets and chats only, or also quotes and payments (needs the server search function)?
7. **Phones and tablets** stay unsupported for now.

---

## 11. Implementation progress (in-file tracker)

**Last updated:** 2026-12-19.

| Phase / item | Status | Evidence | Notes |
|---|---|---|---|
| Phase 1: bug fixes in place (close popover on click, Escape on all popovers, height limit on attention list, 99+ cap, z-index/colour cleanup, platform shortcut hint, placeholder order, Needs attention rows navigate, dead CSS, single page-label source) | Done | `admin-web` `npm run build` passes | All Phase 1 items done, including component split (moved to Phase 2) |
| Phase 2: layout (remove breadcrumb, date range into page headers, live status states with Refresh, account menu contents, component split, remove sidebar identity block) | In progress (code + build) | `admin-web` `npm run build` passes | Breadcrumb removed, live status now shows amber “Connecting…”, a green dot only when live (screen-reader text) and a red “Offline · Refresh” button; account Settings link done; date range moved out of the bar into Overview hero (only page that reads it); sidebar identity block removed; **component split done**: `components/topbar/{Topbar,GlobalSearch,NotificationBell,AccountMenu,LiveStatus,useGlobalSearch,usePopover}`; old `components/Topbar.tsx` now re-exports for backward compat |
| Phase 3: search and notifications that open records (focus hand-off, grouped results, tickets/chats, bell tabs and icons, push card only when off, payload ids) | In progress (code + build) | `admin-web` `npm run build` passes | Generic `focus: { page, id }` hand-off added in `App.tsx`; search results now carry record ids and open the record (bookings/customers/cleaners); Bookings/Customers/Cleaners pages consume focus and open the record; Topbar `onOpenRecord` wired; search results now grouped by type (Bookings/Customers/Cleaners) with bumped limits; arrow-key navigation added to search (Up/Down/Enter/Escape, aria-activedescendant); `pageForNotification` now returns `{ page, focus? }` and notification clicks (bell + push) set focus for booking records; bell Unread/All tabs, type icons and push-card gating done; bell popover is now a dialog with aria-haspopup/controls and Escape returns focus; account menu gained arrow/Home/End/Escape keyboard handling; tickets/chats still not searchable in-bar (need data/RPC) |
| Phase 4: optional (`console_search` RPC, "Jump to" list, category filter chips) | Not started | — | Backend optional |

### Files changed for this pass

- `admin-web/src/components/Topbar.tsx` (Escape on all popovers, platform shortcut hint, placeholder order, 99+ cap, popover close on click, needs-attention navigation, search results carry record ids and open records via `onOpenRecord`)
- `admin-web/src/lib/notifications.ts` (`DeskNotification` gains `page`; all alerts carry a target page)
- `admin-web/src/lib/pages.ts` (new single label source)
- `admin-web/src/App.tsx` (focus hand-off state, `openRecord` helper, passes focus/onFocusHandled to pages, Topbar `onOpenRecord`, sidebar identity removed)
- `admin-web/src/pages/Bookings.tsx`, `Customers.tsx`, `Cleaners.tsx` (consume focus hand-off and open the record)
- `admin-web/src/components/Sidebar.tsx` (identity block removed; uses `navLabel`)
