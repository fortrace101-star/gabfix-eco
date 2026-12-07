import { useMemo, useState } from 'react';
import { BookingDetailsDialog } from '../components/BookingDetailsDialog';
import { BookingPaymentsDialog } from '../components/BookingPaymentsDialog';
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
import { downloadCsv, formatShortDate, ugx } from '../lib/format';
import type { Booking, BookingStatus, Cleaner } from '../types';

const inspectionStatusLabels: Record<string, string> = {
  required: 'needs scheduling',
  scheduled: 'booked',
  in_progress: 'in progress',
  submitted: 'report in',
};

/** F8: the default view is the set the sidebar badge counts, not "everything". */
type View = 'needs-technician' | 'all' | BookingStatus;

const VIEWS: { id: View; label: string }[] = [
  { id: 'needs-technician', label: 'Confirmed · needs technician' },
  { id: 'all', label: 'All statuses' },
  { id: 'Pending', label: 'Pending' },
  { id: 'Confirmed', label: 'Confirmed' },
  { id: 'In progress', label: 'In progress' },
  { id: 'Completed', label: 'Completed' },
  { id: 'Cancelled', label: 'Cancelled' },
];

const DEFAULT_VIEW: View = 'needs-technician';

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

export function BookingsPage({
  bookings,
  cleaners,
  onAssign,
}: {
  bookings: Booking[];
  cleaners: Cleaner[];
  onAssign: (bookingId: string, leadId: string, helperIds: string[]) => void;
}) {
  const [query, setQuery] = useState('');
  const [view, setView] = useState<View>(DEFAULT_VIEW);
  const [dateFilter, setDateFilter] = useState('All dates');
  const [detailsFor, setDetailsFor] = useState<Booking | null>(null);
  const [paymentsFor, setPaymentsFor] = useState<Booking | null>(null);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return bookings.filter((booking) => {
      const matchesQuery =
        !term ||
        [booking.id, booking.customer, booking.service, booking.area, booking.phone]
          .join(' ')
          .toLowerCase()
          .includes(term);
      const matchesView =
        view === 'all'
          ? true
          : view === 'needs-technician'
            ? booking.status === 'Confirmed' && !booking.cleanerId
            : booking.status === view;
      const matchesDate =
        dateFilter === 'All dates' ||
        (dateFilter === 'Today' && booking.dateISO === TODAY) ||
        (dateFilter === 'Tomorrow' && booking.dateISO === addDays(TODAY, 1)) ||
        (dateFilter === 'This week' &&
          booking.dateISO >= weekBounds(TODAY)[0] &&
          booking.dateISO <= weekBounds(TODAY)[1]);
      return matchesQuery && matchesView && matchesDate;
    });
  }, [bookings, dateFilter, query, view]);

  const totalValue = filtered.reduce((sum, booking) => sum + booking.total, 0);
  // Always the whole catalogue, so the stat does not shrink to the row count in the
  // default (needs-technician) view.
  const needsCleaner = bookings.filter((booking) => !booking.cleanerId).length;

  const exportRows = () => {
    downloadCsv(`gabfix-bookings-${TODAY}.csv`, [
      ['Booking', 'Customer', 'Phone', 'Service', 'Location', 'Date', 'Time', 'Hours', 'Cleaner', 'Status', 'Payment', 'Installments', 'Total UGX', 'Paid UGX'],
      ...filtered.map((booking) => [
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

  return (
    <div className="page">
      <PageHeader
        variant="hero"
        eyebrow="Schedule"
        title="Bookings"
        subtitle="Confirm jobs, match cleaners and keep the day moving."
        actions={
          <>
            <Button icon="download" onClick={exportRows}>
              Export CSV
            </Button>
            <Button variant="primary" icon="filter" onClick={() => setView('Pending')}>
              Review pending
            </Button>
          </>
        }
      />

      <div className="stat-strip" aria-label="Booking summary">
        <div>
          <span>Matching bookings</span>
          <strong>{filtered.length}</strong>
        </div>
        <div>
          <span>Value in view</span>
          <strong>{ugx(totalValue)}</strong>
        </div>
        <div>
          <span>Unassigned (all dates)</span>
          <strong className={needsCleaner ? 'money-danger' : undefined}>{needsCleaner}</strong>
        </div>
        <div>
          <span>Completed today</span>
          <strong>{bookings.filter((booking) => booking.dateISO === TODAY && booking.status === 'Completed').length}</strong>
        </div>
      </div>

      <SectionCard>
        <div className="filter-bar">
          <label className="search-field">
            <Icon name="search" size={16} />
            <span className="sr-only">Search bookings</span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search ID, customer, phone or location"
            />
          </label>
          <label className="select-field">
            <span className="sr-only">Status</span>
            <select value={view} onChange={(event) => setView(event.target.value as View)}>
              {VIEWS.map((option) => (
                <option key={option.id} value={option.id}>{option.label}</option>
              ))}
            </select>
          </label>
          <label className="select-field">
            <span className="sr-only">Date</span>
            <select value={dateFilter} onChange={(event) => setDateFilter(event.target.value)}>
              <option>All dates</option>
              <option>Today</option>
              <option>Tomorrow</option>
              <option>This week</option>
            </select>
          </label>
          {(query || view !== DEFAULT_VIEW || dateFilter !== 'All dates') ? (
            <button
              type="button"
              className="text-btn clear-filters"
              onClick={() => {
                setQuery('');
                setView(DEFAULT_VIEW);
                setDateFilter('All dates');
              }}
            >
              Clear filters
            </button>
          ) : null}
        </div>

        {filtered.length ? (
          <div className="table-scroll" role="region" aria-label="Bookings" tabIndex={0}>
            <table className="table">
              <thead>
                <tr>
                  <th>Booking</th>
                  <th>Service</th>
                  <th>Date & time</th>
                  <th>Cleaner</th>
                  <th>Status</th>
                  <th>Payment</th>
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
                {filtered.map((booking) => {
                  const cleaner = cleaners.find((item) => item.id === booking.cleanerId);
                  const support = (booking.crew ?? []).filter(
                    (member) => member.role === 'Support' && member.id !== booking.cleanerId,
                  );
                  return (
                    <tr
                      key={booking.id}
                      className="row-click"
                      tabIndex={0}
                      title={`Open ${booking.id}`}
                      onClick={() => setDetailsFor(booking)}
                      onKeyDown={(event) => {
                        if (event.key !== 'Enter' && event.key !== ' ') return;
                        event.preventDefault();
                        setDetailsFor(booking);
                      }}
                    >
                      <td>
                        <div className="cell-person">
                          <Avatar name={booking.customer} tone="#E8F6EE" size="sm" />
                          <span>
                            <strong>{booking.customer}</strong>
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
                          <small className="cell-sub media-indicator" title={`${booking.media.length} media item${booking.media.length === 1 ? '' : 's'}`}>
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
        ) : (
          <EmptyState
            title={
              view === DEFAULT_VIEW
                ? 'Nothing is waiting for a technician. Nice.'
                : 'No bookings match these filters'
            }
            detail={
              view === DEFAULT_VIEW
                ? 'Every confirmed job has a cleaner. Show all bookings to look further back.'
                : 'Try a different status or date range.'
            }
            action={
              <Button
                variant="primary"
                onClick={() => {
                  setQuery('');
                  setView(view === DEFAULT_VIEW ? 'all' : DEFAULT_VIEW);
                  setDateFilter('All dates');
                }}
              >
                {view === DEFAULT_VIEW ? 'Show all bookings' : 'Reset filters'}
              </Button>
            }
          />
        )}
      </SectionCard>

      {paymentsFor ? (
        <BookingPaymentsDialog
          key={`payments-${paymentsFor.id}`}
          booking={paymentsFor}
          onClose={() => setPaymentsFor(null)}
        />
      ) : null}

      {detailsFor ? (
        <BookingDetailsDialog
          key={`details-${detailsFor.id}`}
          booking={detailsFor}
          cleaners={cleaners}
          onClose={() => setDetailsFor(null)}
          onAssign={onAssign}
          onOpenPayments={(booking) => {
            setDetailsFor(null);
            setPaymentsFor(booking);
          }}
        />
      ) : null}
    </div>
  );
}
