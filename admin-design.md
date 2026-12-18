# Admin web: Bookings page redesign

**File:** `admin-web/src/pages/Bookings.tsx` (plus small additions to `admin-web/src/styles.css`).
**Goal:** the page opens focused on **Confirmed** bookings, while **In progress** and **Completed** stay visible and one click away, without hunting through a dropdown.

Written from the code as it stands. No backend, data-layer or type changes are needed.

---

## 1. What the page does today

| Area | Current behaviour |
|---|---|
| Status filter | A `<select>` with 7 options. The default is `needs-technician` (label "Confirmed · needs technician"), which shows only Confirmed bookings with no cleaner. In progress and Completed exist only as dropdown options. |
| Stat strip | Matching bookings, Value in view, Unassigned (all dates), Completed today. Not clickable. |
| Header actions | Export CSV (exports the filtered rows) and "Review pending" (jumps the dropdown to Pending). |
| Table | Booking, Service, Date & time, Cleaner, Status, Payment, Total/Balance. Rows open `BookingDetailsDialog`. |
| Empty state | When the default view is empty it says "Nothing is waiting for a technician. Nice." |

Problems this causes:
- The default view is narrower than "confirmed orders": a Confirmed booking that already has a cleaner is invisible until you pick another option.
- You cannot see In progress or Completed work without changing the dropdown, and you get no hint of how many exist.
- Status is a hidden choice rather than something you can scan.

Useful facts from the code:
- `BookingStatus` is `'Pending' | 'Confirmed' | 'In progress' | 'Completed' | 'Cancelled'` (`types.ts`).
- `lib/queries.ts` (`STATUS_MAP`) merges server statuses: `confirmed` and `scheduled` become **Confirmed**; `on_the_way` and `in_progress` become **In progress**; `requested` and `awaiting_confirmation` become **Pending**. Leave this mapping alone.
- Payments and Cash already use a tab row (`.tab-row` / `.tab` in `styles.css`) with `role="tablist"` and optional count badges. Reuse that pattern so the console stays consistent.

---

## 2. Target design

### 2.1 Layout (top to bottom)

```
Hero header      Bookings                         [Export CSV] [Review pending]
Summary strip    [ In progress now ] [ Completed today ] [ Needs technician ] [ Value in view ]
Tab row          Confirmed 12 | In progress 3 | Completed 48 | Pending 2 | Cancelled 5 | All 70   [search]
Filter line      [Date ▾]   ( ) Needs technician only (4)                          Clear filters
Table            ...rows for the active tab...
(Confirmed tab only)
  Section        In progress now (3)        ← expanded when count > 0
  Section        Recently completed (5)     ← collapsed by default, "View all completed"
```

### 2.2 Tabs replace the dropdown

- Tabs, in this order: **Confirmed** (default), **In progress**, **Completed**, **Pending**, **Cancelled**, **All**.
- Each tab shows a count badge. Counts respect the search box and the date filter, but not the active tab, so they tell you what you would see if you switched.
- Use the existing `.tab-row`, `.tab`, `.tab.active` classes and `role="tablist"` / `role="tab"` / `aria-selected`, exactly like `pages/Payments.tsx`. The search field moves into the tab row using the existing `.search-field.tab-search` pattern (as Payments does).
- The page always opens on **Confirmed**. `DEFAULT_VIEW` becomes `'Confirmed'`.

### 2.3 "Needs technician" becomes a toggle, not a view

- A small toggle chip under the tabs, visible only on the Confirmed tab: **Needs technician (n)**, where n is Confirmed bookings with no `cleanerId`.
- Off by default. When on, the Confirmed tab shows only unassigned bookings (the old default view).
- Turn it off automatically when the user leaves the Confirmed tab.
- Style the count in the danger tone (`money-danger`) when n is above 0, matching the current "Unassigned" stat.

### 2.4 Summary strip: show the other stages at a glance

Replace the four stat cards. Each of the first three is a button that jumps to its tab (and scrolls the table into view):

| Card | Value | On click |
|---|---|---|
| In progress now | count of `In progress` (all dates) | switch to the In progress tab |
| Completed today | `Completed` with `dateISO === TODAY` | switch to the Completed tab with date filter Today |
| Needs technician | Confirmed with no cleaner, all dates (danger tone if above 0) | switch to Confirmed with the toggle on |
| Value in view | sum of `total` for the rows now shown | not clickable |

"Matching bookings" is dropped: the active tab's badge and a small "Showing n bookings" line above the table already say it.

### 2.5 Peek sections on the Confirmed tab

This is how In progress and Completed stay visible without leaving the default view. Below the Confirmed table, render two collapsible sections that use the same compact row layout:

- **In progress now (n)**: expanded by default when n is above 0; hidden when n is 0. Lists In progress bookings, soonest start first.
- **Recently completed (n)**: collapsed by default. When opened, shows the latest 5 by date and time (newest first), then a "View all completed" link that switches to the Completed tab.

Rules:
- Both sections respect the search box and the date filter (so with "Today" selected they show today's jobs).
- Both are hidden on every other tab, and when "Needs technician only" is on.
- Each section header is a `<button aria-expanded>` with the count.
- Clicking any row opens `BookingDetailsDialog`, same as now.

### 2.5.1 Sorting per tab

The page currently relies on whatever order the data arrives in. Make it explicit:

| Tab | Sort |
|---|---|
| Confirmed, Pending | `dateISO` ascending, then `time` (soonest first) |
| In progress | `dateISO` then `time` ascending |
| Completed, Cancelled | `dateISO` then `time` descending (latest first) |
| All | `dateISO` descending |

### 2.6 Completed and Cancelled can get long

Render the first 25 rows on Completed, Cancelled and All, with a "Show 25 more" button. Do not paginate Confirmed, In progress or Pending.

### 2.7 Date filter

Keep "All dates", "Today", "Tomorrow", "This week". Add **"Yesterday"** and **"Last 7 days"**, because Today and Tomorrow make little sense on the Completed tab. Use the existing `addDays(TODAY, n)` helper.

### 2.8 Empty states (per tab)

| Tab | Title | Detail |
|---|---|---|
| Confirmed | No confirmed bookings right now | Confirmed jobs will appear here once they are accepted. |
| Confirmed + needs technician | Every confirmed job has a cleaner. Nice. | Turn off "Needs technician only" to see all confirmed bookings. |
| In progress | Nothing is in progress | Jobs show here once a cleaner is on the way or on site. |
| Completed | No completed bookings in this range | Try a wider date range. |
| Pending / Cancelled | No pending / cancelled bookings | (short sentence) |
| Any tab with search or date filter active | No bookings match these filters | button: Reset filters (clears search, date and toggle, keeps the tab) |

### 2.9 Header actions

- **Export CSV** keeps exporting exactly what the table shows (the active tab's rows after filters). Columns unchanged. Change the filename to include the tab, for example `gabfix-bookings-confirmed-<TODAY>.csv`.
- **Review pending** now switches to the Pending tab (previously set the dropdown). Show the pending count in the button label when above 0.

---

## 3. Implementation guide

### 3.1 State and derived data (`Bookings.tsx`)

```ts
type Tab = 'Confirmed' | 'In progress' | 'Completed' | 'Pending' | 'Cancelled' | 'all';

const TABS: { id: Tab; label: string }[] = [
  { id: 'Confirmed', label: 'Confirmed' },
  { id: 'In progress', label: 'In progress' },
  { id: 'Completed', label: 'Completed' },
  { id: 'Pending', label: 'Pending' },
  { id: 'Cancelled', label: 'Cancelled' },
  { id: 'all', label: 'All' },
];
const DEFAULT_TAB: Tab = 'Confirmed';

const [tab, setTab] = useState<Tab>(DEFAULT_TAB);
const [needsTechnicianOnly, setNeedsTechnicianOnly] = useState(false);
const [visibleCount, setVisibleCount] = useState(25);   // Completed / Cancelled / All
const [openSections, setOpenSections] = useState({ inProgress: true, completed: false });
```

1. `scoped`: bookings filtered by **search + date only** (the existing `matchesQuery` and `matchesDate` logic, unchanged apart from the two new date options).
2. `counts`: from `scoped`, count per status, plus `all` and `needsTechnician` (`status === 'Confirmed' && !cleanerId`).
3. `rows`: `scoped` filtered by the active tab (and the toggle when the tab is Confirmed), then sorted per 2.5.1, then sliced to `visibleCount` where 2.6 applies. Reset `visibleCount` to 25 whenever the tab, search or date filter changes.
4. `inProgressPeek` and `completedPeek`: from `scoped`, status In progress and Completed, sorted per 2.5.1; the completed list is sliced to 5.
5. Summary strip numbers use the **unscoped** `bookings` (all dates, no search), as "Unassigned" does today, so they do not shrink when filters change. "Value in view" uses `rows`.
6. Keep `exportRows` as is, but run it over `rows` without the 25-row slice (export the whole tab, not only the visible page), and put the tab in the filename.

### 3.2 Components

- Extract the existing `<table>` body into a local component, for example `BookingsTable({ rows, cleaners, onOpen, density })`, so the main table and the peek sections share the same row markup. `density="compact"` hides the Payment column and installment breakdown to keep the peek sections short. Do not change row content for the main table.
- Add a small `PeekSection({ title, count, open, onToggle, children })`.
- Keep `BookingDetailsDialog` and `BookingPaymentsDialog` wiring unchanged.
- Keep the component's props (`bookings`, `cleaners`, `onAssign`) unchanged, so `App.tsx` needs no edit.

### 3.3 Styles (`styles.css`)

Reuse existing classes wherever possible. Additions needed:

1. **Count badge on inactive tabs.** `.tab span` is currently a translucent white box, which is invisible on an inactive (transparent) tab. Add:
   ```css
   .tab:not(.active) span { background: var(--green-50); color: var(--green-700); }
   ```
2. **Clickable summary cards.** Make `.stat-strip > button` look like the existing `.stat-strip > div` (reset button styles, same padding), with a hover and focus-visible state.
3. **Peek sections.** A bordered block with a header button (chevron, title, count) and the compact table below it. Match existing card radius and spacing.
4. **Tab row on narrow screens.** `.tab-row` already wraps; additionally allow `overflow-x: auto` below the existing mobile breakpoint so six tabs plus search do not stack awkwardly.
5. **Toggle chip.** Reuse `.chip` styling for the "Needs technician only" toggle with an on state.

### 3.4 Accessibility

- Tabs: `role="tablist"` on the row, `role="tab"` and `aria-selected` on each tab, `role="tabpanel"` on the table region. Support Left/Right arrow keys between tabs.
- Summary cards are real `<button>` elements with an `aria-label` such as "Show 3 in progress bookings".
- Peek section headers use `aria-expanded` and `aria-controls`.
- Status is never conveyed by colour alone; keep the text in the `StatusChip`.

### 3.5 Cleanups to make while editing

- The comment "F8: the default view is the set the sidebar badge counts" is out of date. `lib/nav-badges.ts` counts pending booking requests for the sidebar, not Confirmed-without-technician. Replace it with a comment describing the new default (Confirmed).
- Remove the unused `'needs-technician'` view type and the `VIEWS` array once the tabs replace them.

---

## 4. Out of scope (do not change)

- `lib/queries.ts`, `STATUS_MAP`, `types.ts`, `lib/nav-badges.ts`, `App.tsx`.
- `BookingDetailsDialog`, `BookingPaymentsDialog`, the assignment flow (`onAssign`).
- CSV columns.
- The hero header design.

## 5. Optional later improvement

`STATUS_MAP` merges `on_the_way` and `in_progress` into one "In progress" status. If you want to tell "On the way" from "On site" in the In progress tab, add an optional `stage` field to `Booking` in `types.ts`, set it in `queries.ts` from the server status, and show it as a small sub-label in the Status cell. This is the only change in this design that touches the data layer, so it is left out of the main scope.

---

## 6. Acceptance checklist

1. Opening Bookings shows the **Confirmed** tab, with every confirmed booking (assigned or not), soonest first.
2. Tab badges show correct counts and update when the search box or date filter changes.
3. The In progress and Completed tabs list the right bookings, and Completed is newest first with a "Show 25 more" button when there are more than 25.
4. On the Confirmed tab, "In progress now" is visible below the table when any exist, and "Recently completed" can be expanded to show the latest 5 and links to the Completed tab.
5. The "Needs technician only" toggle shows only unassigned Confirmed bookings and disappears on other tabs.
6. Each of the first three summary cards jumps to the right tab (and toggle/date filter) and does not shrink when filters change.
7. Search, date filter and Clear filters still work on every tab. Clear filters returns to Confirmed with search, date and toggle reset.
8. Export CSV exports the whole active tab (not only the visible 25 rows), with the same columns, and the tab name in the filename.
9. "Review pending" switches to the Pending tab.
10. Rows still open the details dialog; assigning a cleaner updates the lists, counts and summary cards.
11. Keyboard: tabs work with arrow keys, summary cards and section headers are reachable and operable with Tab/Enter.
12. At mobile width, tabs scroll or wrap cleanly and the table still scrolls inside `.table-scroll`.
13. `npm run build` (or the project's type check and lint) passes.

## 7. Files touched

| File | Action |
|---|---|
| `admin-web/src/pages/Bookings.tsx` | Edit: tabs, toggle, summary strip, peek sections, sorting, pagination, empty states |
| `admin-web/src/styles.css` | Edit: tab count badge fix, clickable summary cards, peek section, mobile tab row |
| Everything else | No change |
