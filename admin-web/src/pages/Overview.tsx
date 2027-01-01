import { useEffect, useMemo, useState } from 'react';
import { AreaBars, RevenueChart } from '../components/charts';
import { AssignCleanerDialog } from '../components/AssignCleanerDialog';
import { GuestFeedbackCard } from '../components/GuestFeedbackCard';
import { ReviewsCard } from '../components/ReviewsCard';
import { Icon } from '../components/Icon';
import {
  Avatar,
  Button,
  KpiCard,
  SectionCard,
  StatusChip,
} from '../components/ui';
import type { DateRange } from '../components/Topbar';
import { useToday } from '../lib/useToday';
import { buildDeskQueues, buildHeroSentence, ageLabel, type DeskQueueRow } from '../lib/desk-queues';
import { summarizeSatisfaction } from '../lib/ratings';
import { compactUgx, formatDateTime } from '../lib/format';
import { loadTickets, type SupportTicket } from '../lib/tickets';
import { supabase } from '../lib/supabase';
import type { AdminRole } from '../lib/auth';
import type { Booking, CashCollection, Cleaner, OperationsSettings, PageId, Payment, PendingHandover } from '../types';
import type { InboxNotification } from '../lib/notifications-inbox';

type JobTab = 'all' | 'needs' | 'progress' | 'done' | 'cancelled';

function activityTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  return sameDay
    ? date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

export function Overview({
  bookings,
  cleaners,
  cash,
  payments,
  pendingHandovers = [],
  dateRange,
  onDateRange,
  userName,
  role = 'admin',
  settings,
  loading = false,
  refreshKey = 0,
  onNavigate,
  onOpenBooking,
    onAssign,
  activity = [],
  notify: _notify,
}: {
  bookings: Booking[];
  cleaners: Cleaner[];
  cash: CashCollection[];
  payments: Payment[];
  pendingHandovers?: PendingHandover[];
  dateRange: DateRange;
  onDateRange?: (range: DateRange) => void;
  userName: string;
  role?: AdminRole;
  settings?: OperationsSettings;
  focus?: { page: PageId; id: string } | null;
  onFocusHandled?: () => void;
  loading?: boolean;
  refreshKey?: number;
  onNavigate: (page: PageId) => void;
  onOpenBooking?: (bookingId: string) => void;
    onAssign: (bookingId: string, cleanerId: string) => void;
  activity?: InboxNotification[];
  notify: (message: string) => void;
}) {
  const TODAY = useToday();
  const [assigning, setAssigning] = useState<Booking | null>(null);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [ticketsFailed, setTicketsFailed] = useState(false);
  const [ticketsLoading, setTicketsLoading] = useState(true);
  const [feedbackStats, setFeedbackStats] = useState<{ average: string; count: number } | null>(null);
  const [lowRatingsCount, setLowRatingsCount] = useState(0);
  const [day, setDay] = useState<'today' | 'tomorrow'>('today');
  const [jobTab, setJobTab] = useState<JobTab>('all');
  const [showAllJobs, setShowAllJobs] = useState(false);
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());

  const reloadTickets = () => {
    setTicketsLoading(true);
    setTicketsFailed(false);
    loadTickets()
      .then((loaded) => {
        setTickets(loaded);
      })
      .catch(() => {
        setTicketsFailed(true);
      })
      .finally(() => {
        setTicketsLoading(false);
      });
  };
  useEffect(() => {
    reloadTickets();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

    const reloadFeedback = () => {
    const start = new Date();
    start.setDate(start.getDate() - 29);
    const startISO = start.toISOString().slice(0, 10);
    const since = `${startISO}T00:00:00`;
    // Satisfaction combines guest-link feedback and app service reviews (S-3).
    void Promise.all([
      supabase.from('booking_feedback').select('booking_id, rating').gte('created_at', since),
      supabase
        .from('reviews')
        .select('booking_id, rating')
        .eq('target_type', 'service')
        .gte('created_at', since),
    ]).then(([feedbackRes, reviewsRes]) => {
      if (feedbackRes.error && reviewsRes.error) return;
      const guest = (feedbackRes.data ?? []).map((row) => ({
        bookingId: row.booking_id,
        rating: row.rating,
      }));
      const app = (reviewsRes.data ?? []).map((row) => ({
        bookingId: row.booking_id,
        rating: row.rating,
      }));
      setFeedbackStats(summarizeSatisfaction(guest, app));
    });
    const weekStart = new Date();
    weekStart.setDate(weekStart.getDate() - 6);
    const weekISO = weekStart.toISOString().slice(0, 10);
    void supabase
      .from('booking_feedback')
      .select('id', { count: 'exact', head: true })
      .lte('rating', 2)
      .gte('created_at', `${weekISO}T00:00:00`)
      .is('followed_up_at', null)
      .then(({ count: lowCount, error: lowError }) => {
        if (lowError) return;
        setLowRatingsCount(lowCount ?? 0);
      });
  };
    useEffect(() => {
    reloadFeedback();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  const supportRole = role === 'support';
  const showMoney = !supportRole;

  const parseTime = (value: string): number => {
    const match = value.trim().match(/^(\d{1,2}):(\d{2})\s*(am|pm)$/i);
    if (!match) return 0;
    let hours = Number(match[1]);
    const minutes = Number(match[2]);
    const meridiem = match[3].toLowerCase();
    if (meridiem === 'pm' && hours < 12) hours += 12;
    if (meridiem === 'am' && hours === 12) hours = 0;
    return hours * 60 + minutes;
  };

  const tomorrowISO = useMemo(() => {
    const d = new Date(`${TODAY}T12:00:00`);
    d.setDate(d.getDate() + 1);
    return d.toISOString().slice(0, 10);
  }, [TODAY]);

  const viewingDate = day === 'today' ? TODAY : tomorrowISO;
  const liveBookings = bookings.filter((booking) => booking.dateISO === viewingDate);
  const sortedLiveBookings = [...liveBookings].sort((a, b) => parseTime(a.time) - parseTime(b.time));

  // Cleaners: on a job = crew member of an In progress booking (A2).
  const busyCleanerIds = new Set(
    liveBookings
      .filter((booking) => booking.status === 'In progress' && booking.cleanerId)
      .map((booking) => booking.cleanerId as string),
  );
  const onJobCleaners = cleaners.filter((cleaner) => busyCleanerIds.has(cleaner.id));
  const offCleaners = cleaners.filter((cleaner) => !cleaner.available);
  const freeCleaners = cleaners.filter(
    (cleaner) => cleaner.available && !busyCleanerIds.has(cleaner.id),
  );

  const todayBookings = liveBookings.filter((booking) => booking.status !== 'Cancelled');
  const doneToday = liveBookings.filter((booking) => booking.status === 'Completed').length;
  const inProgressToday = liveBookings.filter((booking) => booking.status === 'In progress').length;
  const cancelledToday = liveBookings.filter((booking) => booking.status === 'Cancelled').length;

  const averageRating = feedbackStats?.average ?? (cleaners.length
    ? (cleaners.reduce((sum, cleaner) => sum + cleaner.rating, 0) / cleaners.length).toFixed(1)
    : '—');
  const satisfactionDetail = feedbackStats
    ? `${feedbackStats.count} rating${feedbackStats.count === 1 ? '' : 's'} in 30 days`
    : `Across ${cleaners.length} technicians`;

  const todayLabel = new Date(`${TODAY}T12:00:00`).toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const overdueBalances = bookings.filter(
    (booking) => booking.payment === 'Balance due' && booking.dateISO < TODAY && booking.status !== 'Cancelled',
  );
  const openTickets = tickets.filter((ticket) => ticket.status === 'open');
  const activeTickets = tickets.filter((ticket) => ticket.status !== 'resolved');

  // Money owed tile.
  const balancesOwed = overdueBalances.reduce((sum, booking) => sum + (booking.total - booking.paid), 0);
  const cashOwed = cash.filter((entry) => !entry.remitted).reduce((sum, entry) => sum + entry.amountDue, 0);
  const moneyOwed = balancesOwed + cashOwed;

  const windowDays = dateRange === 'Today' ? 1 : dateRange === 'Last 7 days' ? 7 : 30;
  const revenueSeries = Array.from({ length: windowDays }, (_, index) => {
    const day = new Date(`${TODAY}T12:00:00`);
    day.setDate(day.getDate() - (windowDays - 1 - index));
    const dateISO = day.toISOString().slice(0, 10);
    return {
      label: day.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
      value:
        payments
          .filter((payment) => payment.dateISO === dateISO && payment.status === 'Received')
          .reduce((sum, payment) => sum + payment.amount, 0) -
        payments
          .filter((payment) => payment.dateISO === dateISO && payment.status === 'Refunded')
          .reduce((sum, payment) => sum + payment.amount, 0),
    };
  });
  const end = new Date(`${TODAY}T12:00:00`);
  const start = new Date(end);
  start.setDate(start.getDate() - (windowDays === 1 ? 0 : windowDays - 1));
  const startISO = start.toISOString().slice(0, 10);
  const endISO = end.toISOString().slice(0, 10);
  const areaCounts = new Map<string, number>();
  for (const booking of bookings) {
    if (booking.dateISO < startISO || booking.dateISO > endISO) continue;
    areaCounts.set(booking.area, (areaCounts.get(booking.area) ?? 0) + 1);
  }
  const bookingsByArea = [...areaCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([area, count]) => ({ area, count }));
  const topArea = bookingsByArea[0];
  const areaInsight = topArea
    ? `${topArea.area} leads with ${topArea.count} of ${[...areaCounts.values()].reduce((a, b) => a + b, 0)} jobs`
    : 'No jobs in this range';
  const revenue = revenueSeries.reduce((sum, point) => sum + point.value, 0);

  // Payment method split for the selected range (Received payments only).
  const methodTotals = new Map<string, number>();
  for (const payment of payments) {
    if (payment.status !== 'Received') continue;
    if (payment.dateISO < startISO || payment.dateISO > endISO) continue;
    methodTotals.set(payment.method, (methodTotals.get(payment.method) ?? 0) + payment.amount);
  }
  const methodSplit = [...methodTotals.entries()].sort((a, b) => b[1] - a[1]);
  const short = (date: Date) =>
    date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const rangeLabel = windowDays === 1 ? short(end) : `${short(start)} – ${short(end)}`;

  const cleanerFor = (booking: Booking) =>
    cleaners.find((cleaner) => cleaner.id === booking.cleanerId);

  const firstName = userName.trim().split(/\s+/)[0] || 'there';
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  // Job tabs.
  const tabFiltered = sortedLiveBookings.filter((booking) => {
    if (jobTab === 'all') return true;
    if (jobTab === 'needs') return !booking.cleanerId;
    if (jobTab === 'progress') return booking.status === 'In progress';
    if (jobTab === 'done') return booking.status === 'Completed';
    if (jobTab === 'cancelled') return booking.status === 'Cancelled';
    return true;
  });
  // Cancelled and Done sink to bottom in All.
  const orderedJobs =
    jobTab === 'all'
      ? [...tabFiltered].sort((a, b) => {
          const rank = (s: string) => (s === 'Cancelled' || s === 'Completed' ? 1 : 0);
          const r = rank(a.status) - rank(b.status);
          if (r !== 0) return r;
          return parseTime(a.time) - parseTime(b.time);
        })
      : tabFiltered;
  const visibleJobs = showAllJobs ? orderedJobs : orderedJobs.slice(0, 8);

  const tabs: { id: JobTab; label: string; count: number }[] = [
    { id: 'all', label: 'All', count: sortedLiveBookings.length },
    { id: 'needs', label: 'Needs cleaner', count: sortedLiveBookings.filter((b) => !b.cleanerId).length },
    { id: 'progress', label: 'In progress', count: inProgressToday },
    { id: 'done', label: 'Done', count: doneToday },
    { id: 'cancelled', label: 'Cancelled', count: cancelledToday },
  ];

  // Default settings when none are passed (keeps the page working in tests).
  const resolvedSettings = settings ?? {
    notifyUnassigned: true,
    notifyFailedPayment: true,
    cashReminderHours: 24,
  };

  // Single source of truth for desk queues (A6): one rule for unassigned,
  // cash overdue (setting-based) and balances overdue.
  const deskQueues = buildDeskQueues({
    bookings,
    payments,
    cash,
    pendingHandovers,
        tickets,
    settings: resolvedSettings,
    today: TODAY,
    lowRatingsCount,
  });
  const heroSentence = buildHeroSentence(deskQueues);
  const railRows: DeskQueueRow[] = deskQueues;

  const isLate = (booking: Booking) => {
    if (booking.status !== 'Confirmed') return false;
    if (booking.dateISO !== TODAY) return false;
    const now = new Date();
    const mins = now.getHours() * 60 + now.getMinutes();
    return parseTime(booking.time) < mins;
  };

  return (
    <div className="page">
      <section className="page-hero" aria-labelledby="overview-hero-title">
        <div>
          <p className="eyebrow">{todayLabel}</p>
          <h1 id="overview-hero-title">
            {greeting}, {firstName}
          </h1>
          <p className="page-subtitle">{heroSentence}.</p>
        </div>
        <div className="page-actions">
          {onDateRange ? (
            <label className="date-range">
              <Icon name="clock" size={15} />
              <span className="sr-only">Date range</span>
              <select
                value={dateRange}
                onChange={(event) => onDateRange(event.target.value as DateRange)}
                aria-label="Date range"
              >
                <option>Today</option>
                <option>Last 7 days</option>
                <option>Last 30 days</option>
              </select>
            </label>
          ) : null}
          <Button icon="reports" onClick={() => onNavigate('reports')}>
            Reports
          </Button>
          <Button variant="primary" icon="bookings" onClick={() => onNavigate('bookings')}>
            Open bookings
          </Button>
        </div>
      </section>

      {loading ? <p className="page-loading" role="status">Loading the latest data…</p> : null}

      <div className="kpis">
        {showMoney ? (
          <KpiCard
            label="Revenue"
            value={compactUgx(revenue)}
            detail={`${rangeLabel} · paid jobs`}
            icon="payments"
          />
        ) : null}
        <KpiCard
          label="Jobs today"
          value={`${doneToday} of ${todayBookings.length} done`}
          detail={`${inProgressToday} in progress · ${cancelledToday} cancelled`}
          icon="bookings"
          tone="blue"
        />
        <KpiCard
          label="Cleaners"
          value={String(onJobCleaners.length)}
          detail={`${freeCleaners.length} free · ${offCleaners.length} off`}
          icon="cleaners"
          tone="yellow"
        />
        {showMoney ? (
          <KpiCard
            label="Money owed"
            value={compactUgx(moneyOwed)}
            detail={`${overdueBalances.length} balance${overdueBalances.length === 1 ? '' : 's'} · ${pendingHandovers.length} handover${pendingHandovers.length === 1 ? '' : 's'}`}
            icon="cash"
            tone="rose"
          />
        ) : null}
        <KpiCard
          label="Satisfaction"
          value={averageRating}
          detail={satisfactionDetail}
          icon="spark"
          tone="rose"
        />
      </div>

      <div className="chart-grid">
        <SectionCard
          title="Revenue"
          meta={`${rangeLabel} · UGX, VAT inclusive`}
          action={<span className="legend"><i /> Collected revenue</span>}
        >
          <RevenueChart data={revenueSeries} />
          {methodSplit.length ? (
            <div className="method-split">
              {methodSplit.map(([method, amount]) => (
                <div className="method-row" key={method}>
                  <span className="method-label">{method}</span>
                  <span className="method-value">{compactUgx(amount)}</span>
                </div>
              ))}
            </div>
          ) : null}
        </SectionCard>
        <SectionCard title="Bookings by area" meta={`Follows the range · ${[...areaCounts.values()].reduce((a, b) => a + b, 0)} jobs`}>
          <AreaBars data={bookingsByArea} />
          <p className="insight">
            <Icon name="spark" size={14} />
            {areaInsight}.
          </p>
        </SectionCard>
      </div>

      <div className="overview-layout">
        <div className="overview-main">
          <SectionCard
            title={day === 'today' ? "Today's jobs" : "Tomorrow's jobs"}
            meta={`${orderedJobs.length} jobs · earliest first`}
            action={
              <div className="tab-row" role="tablist" aria-label="Day">
                <button
                  type="button"
                  className={day === 'today' ? 'tab active' : 'tab'}
                  onClick={() => setDay('today')}
                >
                  Today
                </button>
                <button
                  type="button"
                  className={day === 'tomorrow' ? 'tab active' : 'tab'}
                  onClick={() => setDay('tomorrow')}
                >
                  Tomorrow
                </button>
              </div>
            }
          >
            <div className="tab-row" role="tablist" aria-label="Job status">
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={jobTab === tab.id}
                  className={jobTab === tab.id ? 'tab active' : 'tab'}
                  onClick={() => setJobTab(tab.id)}
                >
                  {tab.label} {tab.count}
                </button>
              ))}
            </div>
            <div className="table-scroll" role="region" aria-label="Jobs" tabIndex={0}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Booking</th>
                    <th>Service</th>
                    <th>Cleaner</th>
                    <th>Status</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {visibleJobs.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="rail-empty">
                        No jobs {day === 'today' ? 'today' : 'tomorrow'}.
                      </td>
                    </tr>
                  ) : null}
                                    {visibleJobs.map((booking) => {
                    const cleaner = cleanerFor(booking);
                    const late = isLate(booking);
                    return (
                      <tr
                        key={booking.id}
                        className="clickable-row"
                        onClick={() =>
                          onOpenBooking ? onOpenBooking(booking.id) : onNavigate('bookings')
                        }
                      >
                        <td>
                          <div className="cell-person">
                            <Avatar name={booking.customer} tone="#E8F6EE" size="sm" />
                            <span>
                              <strong>{booking.customer}</strong>
                              <small>
                                {booking.id} · {booking.area} · {booking.time}
                                {late ? ' · Late' : ''}
                              </small>
                            </span>
                          </div>
                        </td>
                        <td>
                          <span className="cell-main">{booking.service}</span>
                          <small className="cell-sub">{booking.hours} hours</small>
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
                        </td>
                        <td>
                          <StatusChip label={booking.status} />
                          {late ? <span className="chip warn">Late</span> : null}
                        </td>
                        <td className="align-right">
                          {!booking.cleanerId ? (
                            <button
                              type="button"
                              className="text-btn"
                              onClick={(event) => {
                                event.stopPropagation();
                                setAssigning(booking);
                              }}
                            >
                              Assign
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="icon-btn small"
                              aria-label={`Open ${booking.id}`}
                              onClick={(event) => {
                                event.stopPropagation();
                                if (onOpenBooking) onOpenBooking(booking.id);
                                else onNavigate('bookings');
                              }}
                            >
                              <Icon name="chevronRight" size={16} />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {orderedJobs.length > 8 ? (
              <button
                type="button"
                className="card-link"
                onClick={() => setShowAllJobs((value) => !value)}
              >
                {showAllJobs ? 'Show fewer' : `Show all ${orderedJobs.length}`}
                <Icon name="chevronRight" size={14} />
              </button>
            ) : null}
          </SectionCard>

          <SectionCard title="Cleaners today" meta={`${onJobCleaners.length} on a job · ${freeCleaners.length} free · ${offCleaners.length} off`}>
            <div className="rail-list">
              {cleaners.length === 0 ? (
                <p className="rail-empty">No cleaners.</p>
              ) : (
                cleaners.map((cleaner) => {
                  const state = busyCleanerIds.has(cleaner.id)
                    ? 'On a job'
                    : cleaner.available
                      ? 'Free'
                      : 'Off';
                  return (
                    <div className="rail-item compact" key={cleaner.id}>
                      <div className="rail-item-top">
                        <span>
                          <strong>{cleaner.name}</strong>
                          <small>{cleaner.area} · {cleaner.rating.toFixed(1)} rating</small>
                        </span>
                        <span className="chip info">{state}</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
            <button type="button" className="card-link" onClick={() => onNavigate('cleaners')}>
              Open cleaners <Icon name="chevronRight" size={14} />
            </button>
          </SectionCard>

                    <GuestFeedbackCard />

          <ReviewsCard refreshKey={refreshKey} onOpen={() => onNavigate('reviews')} />

          <SectionCard title="Latest activity" meta="Last 8 events">
            {activity && activity.length ? (
              <div className="rail-list">
                {activity.slice(0, 8).map((item) => (
                  <div className="rail-item compact" key={item.id}>
                    <div className="rail-item-top">
                      <span>
                        <strong>{item.title}</strong>
                        <small>{item.body}</small>
                      </span>
                      <span className="cell-sub">{activityTime(item.created_at)}</span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="rail-empty">No recent activity.</p>
            )}
          </SectionCard>
        </div>

        <aside className="rail" aria-label="Needs your attention">
          <SectionCard title="Needs you now" meta={railRows.length ? `${railRows.reduce((s, r) => s + r.count, 0)} waiting` : 'All clear'}>
            {railRows.length === 0 ? (
              <p className="rail-empty">All clear.</p>
            ) : (
                            <div className="rail-list">
                {railRows.map((row) => {
                  const expanded = expandedRows.has(row.id);
                  const age = ageLabel(row.oldestAt);
                  return (
                    <div className="rail-item compact" key={row.id}>
                      <button
                        type="button"
                        className="rail-row-button"
                        onClick={() => onNavigate(row.page)}
                      >
                        <div className="rail-item-top">
                          <span>
                            <strong>{row.label}</strong>
                            <small>
                              {row.count} waiting{age ? ` · oldest ${age}` : ''}
                            </small>
                          </span>
                          <span className={`rail-count ${row.tone === 'danger' ? 'danger' : ''}`}>{row.count}</span>
                        </div>
                      </button>
                      {row.items && row.items.length ? (
                        <button
                          type="button"
                          className="text-btn"
                          onClick={() =>
                            setExpandedRows((current) => {
                              const next = new Set(current);
                              if (next.has(row.id)) next.delete(row.id);
                              else next.add(row.id);
                              return next;
                            })
                          }
                        >
                          {expanded ? 'Hide' : `Show ${Math.min(row.items.length, 3)}`}
                        </button>
                      ) : null}
                      {expanded && row.items ? (
                        <div className="rail-list">
                          {row.items.slice(0, 3).map((item) => (
                            <div className="rail-item compact" key={item.id}>
                              <small>{item.label}</small>
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </SectionCard>

          <SectionCard title="Support tickets" meta={`${activeTickets.length} need attention · ${openTickets.length} new`}>
            {ticketsLoading ? (
              <p className="rail-empty">Loading tickets…</p>
            ) : ticketsFailed ? (
              <div className="rail-empty">
                <p>Could not load tickets.</p>
                <button type="button" className="text-btn" onClick={reloadTickets}>Retry</button>
              </div>
            ) : activeTickets.length === 0 ? (
              <p className="rail-empty">No open tickets.</p>
            ) : (
              <div className="rail-list">
                {activeTickets.slice(0, 3).map((ticket) => (
                  <div className="rail-item" key={ticket.id}>
                    <div className="rail-item-top">
                      <span>
                        <strong>{ticket.customerName}</strong>
                        <small>{ticket.reference} · {formatDateTime(ticket.lastMessageAt)}</small>
                      </span>
                      <StatusChip label={ticket.status === 'open' ? 'Open' : 'In progress'} />
                    </div>
                    <p>{ticket.subject}</p>
                    <p className="cell-sub">{ticket.lastMessage}</p>
                  </div>
                ))}
              </div>
            )}
            <button type="button" className="card-link" onClick={() => onNavigate('support')}>
              Open the support inbox <Icon name="chevronRight" size={14} />
            </button>
          </SectionCard>
        </aside>
      </div>

      {assigning ? (
        <AssignCleanerDialog
          key={assigning.id}
          booking={assigning}
          cleaners={cleaners}
          onClose={() => setAssigning(null)}
          onAssign={onAssign}
        />
      ) : null}
    </div>
  );
}
