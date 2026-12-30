import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { BookingDetailsDialog } from '../components/BookingDetailsDialog';
import { BookingPaymentsDialog } from '../components/BookingPaymentsDialog';
import { NewBookingDialog } from '../components/NewBookingDialog';
import { Icon } from '../components/Icon';
import {
  Avatar,
  Button,
  EmptyState,
  PageHeader,
  SectionCard,
  StatusChip,
} from '../components/ui';
import { TODAY } from '../data';
import { isNewBooking } from '../lib/booking-beacons';
import { downloadCsv, formatShortDate, ugx } from '../lib/format';
import type { Booking, BookingStatus, Cleaner } from '../types';

const inspectionStatusLabels: Record<string, string> = {
  required: 'needs scheduling',
  scheduled: 'booked',
  in_progress: 'in progress',
  submitted: 'report in',
};

/** The page opens on Confirmed: every confirmed job, assigned or not. */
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
const PAGE_SIZE = 25;
/** An unassigned active booking becomes overdue after this long. */
const OVERDUE_ASSIGNMENT_MS = 2 * 60 * 60 * 1000;

/** Active bookings with no cleaner for more than two hours get a red beacon. */
const isOverdueAssignment = (booking: Booking, now: number): boolean => {
  if (booking.cleanerId) return false;
  if (booking.status === 'Completed' || booking.status === 'Cancelled') return false;
  if (!booking.createdAt) return false;
  const created = Date.parse(booking.createdAt);
  return Number.isFinite(created) && now - created > OVERDUE_ASSIGNMENT_MS;
};
/** Tabs that can grow long, so they show 25 rows at a time. */
const PAGED_TABS: Tab[] = ['Completed', 'Cancelled', 'all'];

const addDays = (iso: string, days: number): string => {
  const date = new Date(`${iso}T12:00:00+03:00`);
  date.setDate(date.getDate() + days);
  return date.toLocaleDateString('en-CA');
};

/** Monday-to-Sunday bounds for the ISO date, so "This week" works on any day. */
const weekBounds = (iso: string): readonly [string, string] => {
  const day = (new Date(`${iso}T12:00:00+03:00`).getDay() + 6) % 7;
  return [addDays(iso, -day), addDays(iso, 6 - day)] as const;
};

const matchesDate = (booking: Booking, dateFilter: string): boolean => {
  if (dateFilter === 'All dates') return true;
  if (dateFilter === 'Today') return booking.dateISO === TODAY;
  if (dateFilter === 'Tomorrow') return booking.dateISO === addDays(TODAY, 1);
  if (dateFilter === 'Yesterday') return booking.dateISO === addDays(TODAY, -1);
  if (dateFilter === 'Last 7 days') {
    return booking.dateISO >= addDays(TODAY, -6) && booking.dateISO <= TODAY;
  }
  if (dateFilter === 'This week') {
    return booking.dateISO >= weekBounds(TODAY)[0] && booking.dateISO <= weekBounds(TODAY)[1];
  }
  return true;
};

/** Newest bookings at the top, oldest at the bottom (by createdAt, then schedule). */
function sortBookings(list: Booking[]): Booking[] {
  return list.slice().sort((a, b) => {
    const createdA = a.createdAt ? Date.parse(a.createdAt) : NaN;
    const createdB = b.createdAt ? Date.parse(b.createdAt) : NaN;
    if (!Number.isNaN(createdA) && !Number.isNaN(createdB) && createdA !== createdB) {
      return createdB - createdA;
    }
    const dateDiff = b.dateISO.localeCompare(a.dateISO);
    if (dateDiff !== 0) return dateDiff;
    const timeDiff = b.time.localeCompare(a.time);
    if (timeDiff !== 0) return timeDiff;
    return a.id.localeCompare(b.id);
  });
}

const tabSlug = (tab: Tab): string => (tab === 'all' ? 'all' : tab.toLowerCase().replace(/\s+/g, '-'));

function BookingsTable({
  rows,
  cleaners,
  onOpen,
  now,
  density = 'full',
}: {
  rows: Booking[];
  cleaners: Cleaner[];
  onOpen: (booking: Booking) => void;
  /** Current time in ms; a booking created in the last 30 minutes gets a beacon. */
  now: number;
  /** Compact hides Payment and installments for the peek sections. */
  density?: 'full' | 'compact';
}) {
  const compact = density === 'compact';
  return (
    <div className="table-scroll">
      <table className="table">
        <thead>
          <tr>
            <th>Booking</th>
            <th>Service</th>
            <th>Date & time</th>
            <th>Cleaner</th>
            <th>Status</th>
            {compact ? null : <th>Payment</th>}
            <th className="align-right">
              <span className="amount-head">
                <span>Total</span>
                <span className="amount-rule" />
                <span className="amount-head-balance">Balance</span>
              </span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((booking) => {
            const cleaner = cleaners.find((item) => item.id === booking.cleanerId);
            const support = (booking.crew ?? []).filter(
              (member) => member.role === 'Support' && member.id !== booking.cleanerId,
            );
            return (
              <tr
                key={booking.id}
                className={`row-click booking-status-row status-${booking.status.toLowerCase().replace(/\s+/g, '-')}`}
                tabIndex={0}
                title={`Open ${booking.id}`}
                onClick={() => onOpen(booking)}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' && event.key !== ' ') return;
                  event.preventDefault();
                  onOpen(booking);
                }}
              >
                <td>
                  <div className="cell-person">
                    <Avatar name={booking.customer} tone="#E8F6EE" size="sm" />
                    <span>
                      <strong>
                        {booking.customer}
                        {isNewBooking(booking, now) ? (
                          <span className="booking-new-beacon" title="Created in the last 30 minutes">
                            New
                          </span>
                        ) : null}
                        {isOverdueAssignment(booking, now) ? (
                          <span
                            className="booking-overdue-beacon"
                            title="No technician assigned for more than 2 hours"
                          >
                            Overdue
                          </span>
                        ) : null}
                      </strong>
                      <small>{booking.id} · {booking.area}</small>
                    </span>
                  </div>
                </td>
                <td>
                  <span className="cell-main">{booking.service}</span>
                  <small className="cell-sub">{booking.hours} hours</small>
                  {booking.inspection ? (
                    <small className="cell-sub inspection-status">
                      Inspection {inspectionStatusLabels[booking.inspection.status] ?? booking.inspection.status}
                      {booking.inspection.scheduledAt
                        ? ` · ${formatShortDate(booking.inspection.scheduledAt.slice(0, 10))}`
                        : ''}
                    </small>
                  ) : null}
                  {booking.media?.length ? (
                    <small
                      className="cell-sub media-indicator"
                      title={`${booking.media.length} media item${booking.media.length === 1 ? '' : 's'}`}
                    >
                      <Icon name="camera" size={12} /> {booking.media.length}
                    </small>
                  ) : null}
                </td>
                <td>
                  <span className="cell-main">{formatShortDate(booking.dateISO)}</span>
                  <small className="cell-sub nowrap">{booking.time}</small>
                </td>
                <td>
                  {cleaner ? (
                    <span className="cleaner-inline">
                      <Avatar name={cleaner.name} tone={cleaner.tone} size="sm" />
                      {cleaner.name}
                    </span>
                  ) : (
                    <span className="unassigned">Needs cleaner</span>
                  )}
                  {support.length ? (
                    <small className="cell-sub crew-support">
                      + {support.map((member) => member.name).join(', ')}
                    </small>
                  ) : null}
                </td>
                <td><StatusChip label={booking.status} /></td>
                {compact ? null : (
                  <td>
                    <StatusChip label={booking.payment} />
                    {booking.installments?.length ? (
                      <div className="installment-list">
                        {booking.installments.map((installment, index) => (
                          <small key={installment.id} className="cell-sub installment-row">
                            <span>
                              {installment.kind === 'Deposit' ? `Deposit ${index + 1}` : installment.kind}
                            </span>
                            <strong>{ugx(installment.amount)}</strong>
                          </small>
                        ))}
                        <small className="cell-sub installment-total">
                          <span>Paid in total</span>
                          <strong>{ugx(booking.paid)}</strong>
                        </small>
                      </div>
                    ) : null}
                  </td>
                )}
                <td className="align-right nowrap">
                  <div className="total-cell">
                    <strong className="total-value">{ugx(booking.total)}</strong>
                    <span className="amount-rule" />
                    <strong className="balance-value">
                      {ugx(Math.max(booking.total - booking.paid, 0))}
                    </strong>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function PeekSection({
  id,
  title,
  count,
  open,
  onToggle,
  children,
}: {
  id: string;
  title: string;
  count: number;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const bodyId = `bookings-${id}-panel`;
  return (
    <section className="peek-section">
      <button
        type="button"
        className="peek-head"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={onToggle}
      >
        <span className="peek-head-title">
          <span className={`peek-chevron${open ? ' is-open' : ''}`}>
            <Icon name="chevronRight" size={15} />
          </span>
          {title} ({count})
        </span>
        <span className="peek-hint">{open ? 'Hide' : 'Show'}</span>
      </button>
      {open ? (
        <div className="peek-body" id={bodyId}>
          {children}
        </div>
      ) : null}
    </section>
  );
}

export function BookingsPage({
  bookings,
  cleaners,
  focus,
  onFocusHandled,
  onAssign,
  canManage = false,
  onReschedule,
  onCancel,
  onCreated,
  notify,
}: {
  bookings: Booking[];
  cleaners: Cleaner[];
  focus?: { page: string; id: string } | null;
  onFocusHandled?: () => void;
  onAssign: (bookingId: string, leadId: string, helperIds: string[]) => void;
  /** Admin and manager only: reschedule and cancel actions in the details drawer. */
  canManage?: boolean;
  onReschedule?: (bookingId: string, dateISO: string, startTime: string) => Promise<void>;
  onCancel?: (bookingId: string, reason: string) => Promise<void>;
  /** Reload the console data after the desk creates a booking (S-1). */
  onCreated?: () => void;
  notify?: (message: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<Tab>(DEFAULT_TAB);
  const [needsTechnicianOnly, setNeedsTechnicianOnly] = useState(false);
  const [dateFilter, setDateFilter] = useState('All dates');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [openSections, setOpenSections] = useState({ inProgress: true, completed: false });
  const [detailsFor, setDetailsFor] = useState<Booking | null>(null);
  const [paymentsFor, setPaymentsFor] = useState<Booking | null>(null);
  const [creating, setCreating] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const tableRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [tab, query, dateFilter]);

  // Consume a focus hand-off: open the details drawer for the named booking.
  useEffect(() => {
    if (!focus || focus.page !== 'bookings' || !focus.id) return;
    const booking = bookings.find((item) => item.id === focus.id);
    if (booking) {
      setDetailsFor(booking);
      onFocusHandled?.();
    }
  }, [focus, bookings, onFocusHandled]);

  // Tick so a "New" beacon disappears once the booking is 30 minutes old.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const selectTab = (next: Tab) => {
    setTab(next);
    setVisibleCount(PAGE_SIZE);
    if (next !== 'Confirmed') setNeedsTechnicianOnly(false);
  };

  const scrollToTable = () => {
    requestAnimationFrame(() => {
      tableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const resetFilters = () => {
    setQuery('');
    setDateFilter('All dates');
    setNeedsTechnicianOnly(false);
  };

  const clearAllFilters = () => {
    resetFilters();
    selectTab(DEFAULT_TAB);
  };

  /** Search + date only: counts and peek sections ignore the active tab. */
  const scoped = useMemo(() => {
    const term = query.trim().toLowerCase();
    return bookings.filter((booking) => {
      const matchesQuery =
        !term ||
        [booking.id, booking.customer, booking.service, booking.area, booking.phone]
          .join(' ')
          .toLowerCase()
          .includes(term);
      return matchesQuery && matchesDate(booking, dateFilter);
    });
  }, [bookings, dateFilter, query]);

  const counts = useMemo(() => {
    const byStatus = (status: BookingStatus) => scoped.filter((booking) => booking.status === status).length;
    return {
      Confirmed: byStatus('Confirmed'),
      'In progress': byStatus('In progress'),
      Completed: byStatus('Completed'),
      Pending: byStatus('Pending'),
      Cancelled: byStatus('Cancelled'),
      all: scoped.length,
      needsTechnician: scoped.filter((booking) => booking.status === 'Confirmed' && !booking.cleanerId).length,
    };
  }, [scoped]);

  const tabRows = useMemo(() => {
    let list = scoped;
    if (tab !== 'all') {
      list = list.filter((booking) => booking.status === tab);
      if (tab === 'Confirmed' && needsTechnicianOnly) {
        list = list.filter((booking) => !booking.cleanerId);
      }
    }
    return sortBookings(list);
  }, [needsTechnicianOnly, scoped, tab]);

  const paged = PAGED_TABS.includes(tab);
  const rows = paged ? tabRows.slice(0, visibleCount) : tabRows;

  const inProgressPeek = useMemo(
    () => sortBookings(scoped.filter((booking) => booking.status === 'In progress')),
    [scoped],
  );
  const completedPeekAll = useMemo(
    () => sortBookings(scoped.filter((booking) => booking.status === 'Completed')),
    [scoped],
  );
  const completedPeek = completedPeekAll.slice(0, 5);

  // Summary cards always read the whole list, so filters never shrink them.
  const inProgressTotal = bookings.filter((booking) => booking.status === 'In progress').length;
  const completedToday = bookings.filter(
    (booking) => booking.status === 'Completed' && booking.dateISO === TODAY,
  ).length;
  const needsTechnicianTotal = bookings.filter(
    (booking) => booking.status === 'Confirmed' && !booking.cleanerId,
  ).length;
  const pendingTotal = bookings.filter((booking) => booking.status === 'Pending').length;
  const totalValue = rows.reduce((sum, booking) => sum + booking.total, 0);

  const filtersActive = query.trim() !== '' || dateFilter !== 'All dates';
  const filtersOrViewActive =
    filtersActive || needsTechnicianOnly || tab !== DEFAULT_TAB;

  const exportRows = () => {
    downloadCsv(`gabfix-bookings-${tabSlug(tab)}-${TODAY}.csv`, [
      ['Booking', 'Customer', 'Phone', 'Service', 'Location', 'Date', 'Time', 'Hours', 'Cleaner', 'Status', 'Payment', 'Installments', 'Total UGX', 'Paid UGX'],
      ...tabRows.map((booking) => [
        booking.id,
        booking.customer,
        booking.phone,
        booking.service,
        booking.area,
        booking.dateISO,
        booking.time,
        booking.hours,
        [
          cleaners.find((cleaner) => cleaner.id === booking.cleanerId)?.name ?? 'Unassigned',
          ...(booking.crew ?? [])
            .filter((member) => member.role === 'Support' && member.id !== booking.cleanerId)
            .map((member) => member.name),
        ].join(' + '),
        booking.status,
        booking.payment,
        (booking.installments ?? [])
          .map((installment) => `${installment.kind} (${installment.method}) ${installment.amount} on ${installment.dateISO}`)
          .join(' + '),
        booking.total,
        booking.paid,
      ]),
    ]);
  };

  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, current: Tab) => {
    const keys = ['ArrowRight', 'ArrowLeft', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const index = TABS.findIndex((option) => option.id === current);
    let nextIndex = index;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % TABS.length;
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + TABS.length) % TABS.length;
    else if (event.key === 'Home') nextIndex = 0;
    else nextIndex = TABS.length - 1;
    selectTab(TABS[nextIndex].id);
    tabRefs.current[nextIndex]?.focus();
  };

  const jumpToTab = (next: Tab, options: { date?: string; needsTechnician?: boolean } = {}) => {
    selectTab(next);
    if (options.date !== undefined) setDateFilter(options.date);
    if (options.needsTechnician !== undefined) setNeedsTechnicianOnly(options.needsTechnician);
    scrollToTable();
  };

  const showPeekSections = tab === 'Confirmed' && !needsTechnicianOnly;
  const emptyState: { title: string; detail: string; action?: ReactNode } = (() => {
    if (filtersActive) {
      return {
        title: 'No bookings match these filters',
        detail: 'Try a different search or date range.',
        action: (
          <Button variant="primary" onClick={resetFilters}>
            Reset filters
          </Button>
        ),
      };
    }
    if (tab === 'Confirmed') {
      if (needsTechnicianOnly) {
        return {
          title: 'Every confirmed job has a cleaner. Nice.',
          detail: 'Turn off "Needs technician only" to see all confirmed bookings.',
        };
      }
      return {
        title: 'No confirmed bookings right now',
        detail: 'Confirmed jobs will appear here once they are accepted.',
      };
    }
    if (tab === 'In progress') {
      return {
        title: 'Nothing is in progress',
        detail: 'Jobs show here once a cleaner is on the way or on site.',
      };
    }
    if (tab === 'Completed') {
      return {
        title: 'No completed bookings in this range',
        detail: 'Try a wider date range.',
      };
    }
    if (tab === 'Pending') {
      return {
        title: 'No pending bookings',
        detail: 'New booking requests will show up here.',
      };
    }
    if (tab === 'Cancelled') {
      return {
        title: 'No cancelled bookings',
        detail: 'Cancelled jobs will show up here.',
      };
    }
    return {
      title: 'No bookings yet',
      detail: 'New bookings will show up here.',
    };
  })();

  return (
    <div className="page">
      <PageHeader
        variant="hero"
        eyebrow="Schedule"
        title="Bookings"
        subtitle="Confirm jobs, match cleaners and keep the day moving."
        actions={
          <>
            {onCreated ? (
              <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>
                New booking
              </Button>
            ) : null}
            <Button icon="download" onClick={exportRows}>
              Export CSV
            </Button>
            <Button variant="primary" icon="filter" onClick={() => jumpToTab('Pending')}>
              {pendingTotal ? `Review pending (${pendingTotal})` : 'Review pending'}
            </Button>
          </>
        }
      />

      <div className="stat-strip" aria-label="Booking summary">
        <button
          type="button"
          aria-label={`Show ${inProgressTotal} in progress bookings`}
          onClick={() => jumpToTab('In progress', { date: 'All dates' })}
        >
          <span>In progress now</span>
          <strong>{inProgressTotal}</strong>
        </button>
        <button
          type="button"
          aria-label={`Show completed bookings for today (${completedToday})`}
          onClick={() => jumpToTab('Completed', { date: 'Today' })}
        >
          <span>Completed today</span>
          <strong>{completedToday}</strong>
        </button>
        <button
          type="button"
          aria-label={`Show ${needsTechnicianTotal} confirmed bookings that need a technician`}
          onClick={() => jumpToTab('Confirmed', { date: 'All dates', needsTechnician: true })}
        >
          <span>Needs technician</span>
          <strong className={needsTechnicianTotal ? 'money-danger' : undefined}>{needsTechnicianTotal}</strong>
        </button>
        <div>
          <span>Value in view</span>
          <strong>{ugx(totalValue)}</strong>
        </div>
      </div>

      <div ref={tableRef}>
        <SectionCard>
          <div className="tab-row" role="tablist" aria-label="Booking views">
            {TABS.map((option, index) => {
              const active = tab === option.id;
              return (
                <button
                  type="button"
                  role="tab"
                  key={option.id}
                  ref={(element) => {
                    tabRefs.current[index] = element;
                  }}
                  id={`bookings-tab-${tabSlug(option.id)}`}
                  aria-selected={active}
                  aria-controls="bookings-panel"
                  tabIndex={active ? 0 : -1}
                  className={`tab${active ? ' active' : ''}`}
                  onClick={() => selectTab(option.id)}
                  onKeyDown={(event) => onTabKeyDown(event, option.id)}
                >
                  {option.label}
                  <span>{counts[option.id]}</span>
                </button>
              );
            })}
            <label className="search-field tab-search">
              <Icon name="search" size={16} />
              <span className="sr-only">Search bookings</span>
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search ID, customer, phone or location"
              />
            </label>
          </div>

          <div className="filter-bar">
            <label className="select-field">
              <span className="sr-only">Date</span>
              <select value={dateFilter} onChange={(event) => setDateFilter(event.target.value)}>
                <option>All dates</option>
                <option>Today</option>
                <option>Tomorrow</option>
                <option>Yesterday</option>
                <option>Last 7 days</option>
                <option>This week</option>
              </select>
            </label>
            {tab === 'Confirmed' ? (
              <button
                type="button"
                className={`chip filter-toggle${needsTechnicianOnly ? ' is-on' : ''}`}
                aria-pressed={needsTechnicianOnly}
                onClick={() => setNeedsTechnicianOnly((current) => !current)}
              >
                Needs technician only
                <span className={`filter-toggle-count${counts.needsTechnician ? ' money-danger' : ''}`}>
                  ({counts.needsTechnician})
                </span>
              </button>
            ) : null}
            {filtersOrViewActive ? (
              <button type="button" className="text-btn clear-filters" onClick={clearAllFilters}>
                Clear filters
              </button>
            ) : null}
          </div>

          <p className="bookings-count-note">
            Showing {rows.length}
            {rows.length < tabRows.length ? ` of ${tabRows.length}` : ''}{' '}
            booking{rows.length === 1 && tabRows.length === 1 ? '' : 's'}
          </p>

          <div
            id="bookings-panel"
            role="tabpanel"
            aria-labelledby={`bookings-tab-${tabSlug(tab)}`}
            tabIndex={0}
            className="bookings-panel"
          >
            {rows.length ? (
              <BookingsTable
                rows={rows}
                cleaners={cleaners}
                now={now}
                onOpen={(booking) => setDetailsFor(booking)}
              />
            ) : (
              <EmptyState title={emptyState.title} detail={emptyState.detail} action={emptyState.action} />
            )}
          </div>

          {paged && rows.length < tabRows.length ? (
            <div className="bookings-more">
              <Button variant="secondary" onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}>
                Show {Math.min(PAGE_SIZE, tabRows.length - rows.length)} more
              </Button>
            </div>
          ) : null}

          {showPeekSections && inProgressPeek.length ? (
            <PeekSection
              id="in-progress"
              title="In progress now"
              count={inProgressPeek.length}
              open={openSections.inProgress}
              onToggle={() => setOpenSections((current) => ({ ...current, inProgress: !current.inProgress }))}
            >
              <BookingsTable
                rows={inProgressPeek}
                cleaners={cleaners}
                now={now}
                onOpen={(booking) => setDetailsFor(booking)}
                density="compact"
              />
            </PeekSection>
          ) : null}

          {showPeekSections && completedPeekAll.length ? (
            <PeekSection
              id="completed"
              title="Recently completed"
              count={completedPeekAll.length}
              open={openSections.completed}
              onToggle={() => setOpenSections((current) => ({ ...current, completed: !current.completed }))}
            >
              <BookingsTable
                rows={completedPeek}
                cleaners={cleaners}
                now={now}
                onOpen={(booking) => setDetailsFor(booking)}
                density="compact"
              />
              <div className="peek-foot">
                <button type="button" className="text-btn" onClick={() => selectTab('Completed')}>
                  View all completed
                </button>
              </div>
            </PeekSection>
          ) : null}
        </SectionCard>
      </div>

      {paymentsFor ? (
        <BookingPaymentsDialog
          key={`payments-${paymentsFor.id}`}
          booking={paymentsFor}
          onClose={() => setPaymentsFor(null)}
        />
      ) : null}

      {creating ? (
        <NewBookingDialog
          onClose={() => setCreating(false)}
          onCreated={onCreated ?? (() => undefined)}
          notify={notify ?? (() => undefined)}
        />
      ) : null}

      {detailsFor ? (
        <BookingDetailsDialog
          key={`details-${detailsFor.id}`}
          booking={detailsFor}
          cleaners={cleaners}
          onClose={() => setDetailsFor(null)}
          onAssign={onAssign}
          canManage={canManage}
          onReschedule={onReschedule}
          onCancel={onCancel}
          onOpenPayments={(booking) => {
            setDetailsFor(null);
            setPaymentsFor(booking);
          }}
          onUpdated={onCreated}
          notify={notify}
        />
      ) : null}
    </div>
  );
}
