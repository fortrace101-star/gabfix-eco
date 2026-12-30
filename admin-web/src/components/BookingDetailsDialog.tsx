import { useEffect, useMemo, useRef, useState } from 'react';
import { TODAY } from '../data';
import { downloadBookingPdf } from '../lib/booking-pdf';
import { cx, formatDate, formatShortDate, ugx } from '../lib/format';
import { loadEligibleTechnicians, type EligibleTechnician } from '../lib/queries';
import { staffApi, staffApiBase } from '../lib/staff-api';
import { supabase } from '../lib/supabase';
import type { Booking, Cleaner } from '../types';
import { Icon } from './Icon';
import { Avatar, Button, Drawer, StatusChip } from './ui';

const inspectionStatusLabels: Record<string, string> = {
  required: 'needs scheduling',
  scheduled: 'booked',
  in_progress: 'in progress',
  submitted: 'report in',
};

/** "9:00 am" → "09:00" for the reschedule time input. */
function to24Hour(label: string): string {
  const match = label.match(/(\d{1,2}):(\d{2})\s*(am|pm)/i);
  if (!match) return '09:00';
  let hour = Number(match[1]) % 12;
  if (match[3].toLowerCase() === 'pm') hour += 12;
  return `${String(hour).padStart(2, '0')}:${match[2]}`;
}

/**
 * Everything about one booking that does not fit in a table row: the customer,
 * the job brief the customer filled in, the crew and the money, plus team
 * assignment. Rows in `Bookings` open this dialog.
 */
export function BookingDetailsDialog({
  booking,
  cleaners,
  onClose,
  onAssign,
  onOpenPayments,
  canManage = false,
  onReschedule,
  onCancel,
  onUpdated,
  notify,
}: {
  booking: Booking;
  cleaners: Cleaner[];
  onClose: () => void;
  onAssign: (bookingId: string, leadId: string, helperIds: string[]) => void;
  onOpenPayments: (booking: Booking) => void;
  /** Admin and manager only: show reschedule and cancel controls. */
  canManage?: boolean;
  onReschedule?: (bookingId: string, dateISO: string, startTime: string) => Promise<void>;
  onCancel?: (bookingId: string, reason: string) => Promise<void>;
  onUpdated?: () => void;
  notify?: (message: string) => void;
}) {
  const completed = booking.status === 'Completed';
  const canReschedule =
    Boolean(canManage && onReschedule) &&
    (booking.status === 'Pending' || booking.status === 'Confirmed');
  const canCancel =
    Boolean(canManage && onCancel) &&
    booking.status !== 'Completed' &&
    booking.status !== 'Cancelled';
  const [newDate, setNewDate] = useState(booking.dateISO);
  const [newTime, setNewTime] = useState(() => to24Hour(booking.time));
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [total, setTotal] = useState(booking.total);
  const [extraHours, setExtraHours] = useState(1);
  const [extraBusy, setExtraBusy] = useState(false);
  const [extraError, setExtraError] = useState<string | null>(null);
  const [extraMessage, setExtraMessage] = useState<string | null>(null);
  const initialLead = booking.cleanerId ?? '';
  const initialHelpers = (booking.crew ?? [])
    .filter((member) => member.role === 'Support')
    .map((member) => member.id);
  const [leadId, setLeadId] = useState(initialLead);
  const [helperIds, setHelperIds] = useState<string[]>(initialHelpers);

  // Who the database says would pass the same rules the assign RPC applies.
  const [options, setOptions] = useState<EligibleTechnician[] | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [showHidden, setShowHidden] = useState(false);
  const [stageNo, setStageNo] = useState<number | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [guestLinkUrl, setGuestLinkUrl] = useState<string | null>(null);
  const [guestLinkBusy, setGuestLinkBusy] = useState(false);
  const [guestLinkError, setGuestLinkError] = useState<string | null>(null);
  const detailsRef = useRef<HTMLDivElement>(null);

  const jumpToStage = (no: number) => {
    setStageNo(no);
    detailsRef.current
      ?.querySelector(`[data-stage="${no}"]`)
      ?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };

  useEffect(() => {
    let alive = true;
    setOptions(null);
    setLoadErr(null);
    loadEligibleTechnicians(booking.id)
      .then((rows) => {
        if (alive) setOptions(rows);
      })
      .catch((error: unknown) => {
        if (alive) {
          setLoadErr(error instanceof Error ? error.message : 'Could not load technicians.');
        }
      });
    return () => {
      alive = false;
    };
  }, [booking.id]);

  const selected = useMemo(
    () => new Set([leadId, ...helperIds].filter(Boolean)),
    [leadId, helperIds],
  );

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    const matches = (option: EligibleTechnician) =>
      !term || `${option.name} ${option.phone}`.toLowerCase().includes(term);
    return (options ?? [])
      .filter((option) => selected.has(option.id) || option.eligible || showHidden)
      .filter((option) => selected.has(option.id) || matches(option))
      .sort(
        (a, b) =>
          Number(selected.has(b.id)) - Number(selected.has(a.id)) ||
          a.name.localeCompare(b.name),
      );
  }, [options, search, selected, showHidden]);

  const hidden = (options ?? []).filter(
    (option) => !option.eligible && !selected.has(option.id),
  );

  const balance = Math.max(total - booking.paid, 0);
  const installments = booking.installments ?? [];

  // The customer booked a crew size; saving fewer people would under-staff the job.
  const needed = Math.max(1, booking.techniciansNeeded ?? 1);
  const selectedCount = (leadId ? 1 : 0) + helperIds.length;
  const shortStaffed = selectedCount > 0 && selectedCount < needed;

  const changed =
    leadId !== initialLead ||
    helperIds.length !== initialHelpers.length ||
    helperIds.some((id, index) => id !== initialHelpers[index]);

  const toggleMember = (id: string) => {
    if (leadId === id) {
      if (helperIds.length > 0) {
        setLeadId(helperIds[0]);
        setHelperIds(helperIds.slice(1));
      } else {
        setLeadId('');
      }
      return;
    }
    if (helperIds.includes(id)) {
      setHelperIds(helperIds.filter((member) => member !== id));
      return;
    }
    if (!leadId) {
      setLeadId(id);
      return;
    }
    setHelperIds([...helperIds, id]);
  };

  const makeLead = (id: string) => {
    if (id === leadId) return;
    const nextHelpers = helperIds.filter((member) => member !== id);
    if (leadId) nextHelpers.unshift(leadId);
    setLeadId(id);
    setHelperIds(nextHelpers);
  };

  const teamSummary = (() => {
    const names = (booking.crew ?? []).map((member) => member.name);
    if (names.length === 0) return null;
    return names.join(', ');
  })();

  return (
    <Drawer
      open
      wide
      title={`${booking.customer} · ${booking.id}`}
      description={`${booking.service} · ${booking.area} · ${formatDate(booking.dateISO)}, ${booking.time}`}
      onClose={onClose}
      footer={
        <>
          <Button icon="payments" onClick={() => onOpenPayments(booking)}>
            Payments
          </Button>
          <Button
            icon="download"
            disabled={pdfBusy}
            onClick={async () => {
              setPdfBusy(true);
              try {
                await downloadBookingPdf(booking);
              } finally {
                setPdfBusy(false);
              }
            }}
          >
            {pdfBusy ? 'Preparing…' : 'Download PDF'}
          </Button>
          <Button onClick={onClose}>Close</Button>
          {completed ? null : (
            <Button
              variant="primary"
              icon="check"
              disabled={!leadId || !changed || shortStaffed}
              onClick={() => {
                onAssign(booking.id, leadId, helperIds);
                onClose();
              }}
            >
              {booking.cleanerId ? 'Save team' : 'Assign team'}
            </Button>
          )}
        </>
      }
    >
      <div className="booking-detail-grid">
        <div className="detail-item">
          <span className="detail-label">Customer</span>
          <span className="detail-value">{booking.customer}</span>
          <small className="cell-sub">{booking.phone || 'No phone on file'}</small>
        </div>
        <div className="detail-item">
          <span className="detail-label">Service</span>
          <span className="detail-value">{booking.service}</span>
          <small className="cell-sub">{booking.hours} hours</small>
        </div>
        <div className="detail-item">
          <span className="detail-label">Date & time</span>
          <span className="detail-value">{formatShortDate(booking.dateISO)}</span>
          <small className="cell-sub">{booking.time}</small>
        </div>
        <div className="detail-item">
          <span className="detail-label">Status</span>
          <span className="detail-value">
            <StatusChip label={booking.status} /> <StatusChip label={booking.payment} />
          </span>
          {booking.inspection ? (
            <small className="cell-sub">
              Inspection {inspectionStatusLabels[booking.inspection.status] ?? booking.inspection.status}
              {booking.inspection.scheduledAt
                ? ` · ${formatShortDate(booking.inspection.scheduledAt.slice(0, 10))}`
                : ''}
            </small>
          ) : null}
        </div>
      </div>

      <div className="payment-summary">
        <div>
          <span>Total</span>
          <strong>{ugx(total)}</strong>
        </div>
        <div>
          <span>Paid</span>
          <strong className="money-paid">{ugx(booking.paid)}</strong>
        </div>
        <div>
          <span>Balance</span>
          <strong className="money-danger">{ugx(balance)}</strong>
        </div>
      </div>

      {installments.length ? (
        <div className="installment-list detail-installments">
          {installments.map((installment, index) => (
            <small key={installment.id} className="cell-sub installment-row">
              <span>
                {installment.kind === 'Deposit' ? `Deposit ${index + 1}` : installment.kind}
                {' · '}{installment.method}
              </span>
              <strong>{ugx(installment.amount)}</strong>
            </small>
          ))}
        </div>
      ) : null}

      {booking.status !== 'Cancelled' ? (
        <div className="detail-section">
          <strong className="detail-section-title">Guest link</strong>
          <small className="cell-sub" style={{ marginBottom: 8, display: 'block' }}>
            Share a link with the customer so they can view and pay this booking.
          </small>
          {guestLinkUrl ? (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <input
                type="text"
                readOnly
                value={guestLinkUrl}
                className="text-input"
                style={{ flex: 1, minWidth: 200 }}
                onFocus={(event) => event.currentTarget.select()}
              />
              <Button
                variant="secondary"
                onClick={() => {
                  void navigator.clipboard?.writeText(guestLinkUrl);
                }}
              >
                Copy
              </Button>
              <Button
                variant="danger"
                disabled={guestLinkBusy}
                onClick={async () => {
                  setGuestLinkBusy(true);
                  setGuestLinkError(null);
                  try {
                    await staffApi.revokeGuestLink(booking.id);
                    setGuestLinkUrl(null);
                  } catch (error) {
                    setGuestLinkError(error instanceof Error ? error.message : 'Could not revoke the link.');
                  } finally {
                    setGuestLinkBusy(false);
                  }
                }}
              >
                {guestLinkBusy ? 'Revoking…' : 'Revoke'}
              </Button>
            </div>
          ) : (
            <Button
              variant="secondary"
              disabled={guestLinkBusy}
              onClick={async () => {
                setGuestLinkBusy(true);
                setGuestLinkError(null);
                try {
                  const result = await staffApi.createGuestLink(booking.id);
                  const token = result.guestLink.token;
                  // Hosted Supabase functions send HTML as plain text, so a
                  // hosted console serves the page through its own /api proxy.
                  const localApi = /^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/i.test(
                    staffApiBase,
                  );
                  setGuestLinkUrl(
                    !localApi && typeof window !== 'undefined'
                      ? `${window.location.origin}/api/guest/${encodeURIComponent(token)}`
                      : result.guestLink.url ?? `${staffApiBase}/guest/${token}`,
                  );
                } catch (error) {
                  setGuestLinkError(error instanceof Error ? error.message : 'Could not create the link.');
                } finally {
                  setGuestLinkBusy(false);
                }
              }}
            >
              {guestLinkBusy ? 'Creating…' : 'Create guest link'}
            </Button>
          )}
          {guestLinkError ? <p className="form-error">{guestLinkError}</p> : null}
        </div>
      ) : null}

      {(booking.status === 'In progress' || booking.status === 'Completed') ? (
        <div className="detail-section">
          <strong className="detail-section-title">Add extra hours</strong>
          <small className="cell-sub" style={{ marginBottom: 8, display: 'block' }}>
            Adds extra technician hours to this job and raises the total. The service must bill extra hours.
          </small>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <input
              type="number"
              className="text-input"
              style={{ width: 90 }}
              min={1}
              max={12}
              value={extraHours}
              onChange={(event) =>
                setExtraHours(Math.min(12, Math.max(1, Math.floor(Number(event.target.value) || 1))))
              }
            />
            <Button
              variant="secondary"
              disabled={extraBusy}
              onClick={async () => {
                setExtraBusy(true);
                setExtraError(null);
                setExtraMessage(null);
                try {
                  const { data, error } = await (supabase as any).rpc('add_extra_hours', {
                    p_booking: booking.id,
                    p_hours: extraHours,
                  });
                  if (error) throw new Error(error.message);
                  const nextTotal = typeof data === 'number' ? data : Number(data);
                  if (!Number.isFinite(nextTotal)) throw new Error('Unexpected total from server.');
                  setTotal(nextTotal);
                  setExtraMessage(`Total is now ${ugx(nextTotal)}.`);
                  onUpdated?.();
                  notify?.(`Extra hours added. New total ${ugx(nextTotal)}.`);
                } catch (cause) {
                  setExtraError(cause instanceof Error ? cause.message : 'Could not add extra hours.');
                } finally {
                  setExtraBusy(false);
                }
              }}
            >
              {extraBusy ? 'Adding…' : 'Add extra hours'}
            </Button>
          </div>
          {extraError ? <p className="form-error">{extraError}</p> : null}
          {extraMessage ? <p className="cell-sub">{extraMessage}</p> : null}
        </div>
      ) : null}

      <section className="detail-section job-details">
        <div className="job-details-head">
          <strong className="detail-section-title">Job details</strong>
          <nav className="stage-chips" aria-label="Jump to stage">
            {(booking.stages ?? []).map((stage) => (
              <button
                key={stage.no}
                type="button"
                className={cx('stage-chip', stageNo === stage.no && 'is-on')}
                onClick={() => jumpToStage(stage.no)}
              >
                <span>{stage.no}</span>
                {stage.title}
              </button>
            ))}
          </nav>
        </div>

        <div
          className="job-details-scroll"
          ref={detailsRef}
          tabIndex={0}
          role="region"
          aria-label="Job details"
        >
          {(booking.stages ?? []).map((stage) => (
            <div key={stage.no} data-stage={stage.no} className="stage-block">
              <h4 className="stage-title">
                <span>{stage.no}</span>
                {stage.title}
              </h4>
              {stage.groups.length === 0 ? (
                <p className="cell-sub">Not recorded for this booking.</p>
              ) : (
                stage.groups.map((group) => (
                  <div key={group.id} className="detail-group">
                    <span className="detail-group-title">{group.title}</span>
                    <dl className="detail-facts">
                      {group.rows.map((row, index) => (
                        <div
                          key={`${row.label}-${index}`}
                          className={cx('detail-fact', !row.answered && 'is-blank')}
                        >
                          <dt>{row.label}</dt>
                          <dd>{row.value}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                ))
              )}
            </div>
          ))}
        </div>
      </section>

      {booking.checklist?.length ? (
        <div className="detail-section">
          <strong className="detail-section-title">Checklist</strong>
          <dl className="detail-facts">
            {booking.checklist.map((item, index) => (
              <div key={`${item.label}-${index}`} className="detail-fact">
                <dt>{item.label}</dt>
                <dd>
                  {item.kind === 'check'
                    ? item.value === 'yes'
                      ? 'Done'
                      : 'Not done'
                    : item.value || 'Not answered'}
                  {item.customerVisible ? ' · Shown to customer' : ''}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ) : null}

      {booking.media?.length ? (
        <div className="detail-section">
          <strong className="detail-section-title">
            <Icon name="camera" size={14} /> Media ({booking.media.length})
          </strong>
          <div className="detail-media">
            {booking.media.map((item) =>
              item.url ? (
                <a
                  key={item.id}
                  className="detail-media-item detail-media-thumb"
                  href={item.url}
                  target="_blank"
                  rel="noreferrer"
                  title={item.kind === 'video' ? 'Open video' : 'Open photo'}
                >
                  {item.kind === 'video' ? (
                    <>
                      <Icon name="camera" size={16} />
                      Video{item.durationSec ? ` · ${item.durationSec}s` : ''}
                    </>
                  ) : (
                    <img src={item.url} alt="Customer photo" loading="lazy" />
                  )}
                </a>
              ) : (
                <span key={item.id} className="detail-media-item" title="Preview unavailable">
                  <Icon name={item.kind === 'video' ? 'camera' : 'image'} size={16} />
                  {item.kind === 'video' ? 'Video' : 'Photo'}
                </span>
              ),
            )}
          </div>
        </div>
      ) : null}

      {(canReschedule || canCancel) ? (
        <div className="detail-section booking-manage">
          <button
            type="button"
            className="booking-manage-toggle"
            aria-expanded={manageOpen}
            aria-controls="booking-manage-body"
            onClick={() => setManageOpen((open) => !open)}
          >
            <strong className="detail-section-title">Manage booking</strong>
            <Icon name={manageOpen ? 'chevronDown' : 'chevronRight'} size={15} />
          </button>
          {manageOpen && canReschedule ? (
            <div className="booking-manage-block">
              <span className="field-label">Reschedule</span>
              <div className="booking-manage-row">
                <label className="field">
                  <span className="field-label">New date</span>
                  <input
                    type="date"
                    className="text-input"
                    value={newDate}
                    min={TODAY}
                    onChange={(event) => {
                      setNewDate(event.target.value);
                      setScheduleError(null);
                    }}
                  />
                </label>
                <label className="field">
                  <span className="field-label">Start time</span>
                  <input
                    type="time"
                    className="text-input"
                    value={newTime}
                    onChange={(event) => {
                      setNewTime(event.target.value);
                      setScheduleError(null);
                    }}
                  />
                </label>
                <Button
                  variant="secondary"
                  disabled={savingSchedule || !newDate || !newTime}
                  onClick={async () => {
                    if (!onReschedule) return;
                    setSavingSchedule(true);
                    setScheduleError(null);
                    try {
                      await onReschedule(booking.id, newDate, newTime);
                      onClose();
                    } catch (error) {
                      setScheduleError(error instanceof Error ? error.message : 'Could not reschedule this booking.');
                    } finally {
                      setSavingSchedule(false);
                    }
                  }}
                >
                  {savingSchedule ? 'Saving…' : 'Save new time'}
                </Button>
              </div>
              {scheduleError ? <p className="form-error">{scheduleError}</p> : null}
            </div>
          ) : null}
          {manageOpen && canCancel ? (
            <div className="booking-manage-block" id="booking-manage-body">
              {cancelOpen ? (
                <>
                  <label className="field">
                    <span className="field-label">Reason for cancelling</span>
                    <input
                      type="text"
                      className="text-input"
                      value={cancelReason}
                      placeholder="Tell the customer why this booking is cancelled"
                      onChange={(event) => {
                        setCancelReason(event.target.value);
                        setCancelError(null);
                      }}
                    />
                  </label>
                  {cancelError ? <p className="form-error">{cancelError}</p> : null}
                  <div className="booking-manage-actions">
                    <Button
                      variant="danger"
                      disabled={cancelling}
                      onClick={async () => {
                        if (!onCancel) return;
                        if (!cancelReason.trim()) {
                          setCancelError('Give a reason for cancelling.');
                          return;
                        }
                        setCancelling(true);
                        setCancelError(null);
                        try {
                          await onCancel(booking.id, cancelReason.trim());
                          onClose();
                        } catch (error) {
                          setCancelError(error instanceof Error ? error.message : 'Could not cancel this booking.');
                        } finally {
                          setCancelling(false);
                        }
                      }}
                    >
                      {cancelling ? 'Cancelling…' : 'Confirm cancellation'}
                    </Button>
                    <Button
                      onClick={() => {
                        setCancelOpen(false);
                        setCancelError(null);
                      }}
                    >
                      Keep booking
                    </Button>
                  </div>
                </>
              ) : (
                <div className="booking-manage-actions">
                  <Button
                    variant="danger"
                    onClick={() => {
                      setCancelReason('');
                      setCancelError(null);
                      setCancelOpen(true);
                    }}
                  >
                    Cancel booking
                  </Button>
                </div>
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      {completed ? (
        <div className="detail-section">
          <strong className="detail-section-title">
            Technicians
            {teamSummary ? (
              <span className="detail-crew">{teamSummary}</span>
            ) : (
              <span className="unassigned">No team recorded</span>
            )}
          </strong>
          <small className="cell-sub" style={{ marginBottom: 8, display: 'block' }}>
            This job is completed. The technician team is read-only and released for other jobs.
          </small>
          {booking.crew?.length ? (
            <div className="cleaner-picker" role="list" aria-label="Assigned technicians">
              {booking.crew.map((member) => (
                <div key={member.id} className="cleaner-option" role="listitem">
                  <Avatar
                    name={member.name}
                    tone={cleaners.find((cleaner) => cleaner.id === member.id)?.tone ?? '#E2EFE8'}
                  />
                  <span className="cleaner-option-main">
                    <strong>{member.name}</strong>
                    <span>{member.role === 'Lead' ? 'Team lead' : 'Support'}</span>
                  </span>
                  <span className="chip chip-success">Done</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="cell-sub">No technicians were assigned to this job.</p>
          )}
        </div>
      ) : (
      <div className="detail-section">
        <strong className="detail-section-title">
          Technicians
          {teamSummary ? (
            <span className="detail-crew">{teamSummary}</span>
          ) : (
            <span className="unassigned">Needs team</span>
          )}
        </strong>
        <small className="cell-sub" style={{ marginBottom: 8, display: 'block' }}>
          Select team members. Use “Make lead” to choose the team lead. Click the lead button again to remove that person.
        </small>
        <small
          className="cell-sub"
          style={{ marginBottom: 8, display: 'block', color: shortStaffed ? 'var(--danger, #b42318)' : undefined }}
        >
          {`This job needs ${needed} technician${needed === 1 ? '' : 's'} · ${selectedCount} selected`}
          {shortStaffed ? ' — add another before saving.' : ''}
        </small>
        <div className="picker-search">
          <Icon name="search" size={16} />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search technicians by name or phone"
            aria-label="Search technicians"
          />
          {search ? (
            <button type="button" className="text-btn" onClick={() => setSearch('')}>
              Clear
            </button>
          ) : null}
        </div>

        {loadErr ? <p className="form-error">{loadErr}</p> : null}
        {options === null && !loadErr ? (
          <p className="cell-sub">Checking who is free…</p>
        ) : null}
        {options && visible.length === 0 ? (
          <p className="cell-sub">
            {search
              ? `No technician matches “${search}”.`
              : 'No qualified, free technician for this job window.'}
          </p>
        ) : null}

        <div className="cleaner-picker" role="group" aria-label="Available technicians">
          {visible.map((option) => {
            const isLead = leadId === option.id;
            const isHelper = helperIds.includes(option.id);
            const isSelected = isLead || isHelper;
            const person = cleaners.find((cleaner) => cleaner.id === option.id);
            const detail = person
              ? `${person.area} · ${person.rating.toFixed(1)} rating`
              : option.reason ?? option.phone ?? '';
            return (
              <div
                key={option.id}
                className={`cleaner-option${isSelected ? ' selected' : ''}`}
                style={{ display: 'flex', gap: 8, alignItems: 'center' }}
              >
                <button
                  type="button"
                  aria-pressed={isSelected}
                  style={{
                    all: 'unset',
                    cursor: option.eligible || isSelected ? 'pointer' : 'not-allowed',
                    display: 'flex',
                    gap: 8,
                    alignItems: 'center',
                    flex: 1,
                    opacity: option.eligible || isSelected ? 1 : 0.6,
                  }}
                  onClick={() => toggleMember(option.id)}
                  disabled={!option.eligible && !isSelected}
                >
                  <Avatar name={option.name} tone={person?.tone ?? '#E2EFE8'} />
                  <span className="cleaner-option-main">
                    <strong>{option.name}</strong>
                    <span>{detail}</span>
                  </span>
                </button>
                {isSelected ? (
                  <button
                    type="button"
                    className={`btn btn-sm ${isLead ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => (isLead ? toggleMember(option.id) : makeLead(option.id))}
                    aria-label={isLead ? `${option.name} is team lead` : `Make ${option.name} team lead`}
                    title={isLead ? 'Team lead (click to remove)' : 'Make team lead'}
                  >
                    {isLead ? 'Lead' : 'Make lead'}
                  </button>
                ) : (
                  <StatusChip label={option.eligible ? 'Available' : option.reason ?? 'Unavailable'} />
                )}
              </div>
            );
          })}
        </div>

        {hidden.length > 0 ? (
          <button
            type="button"
            className="text-btn"
            onClick={() => setShowHidden((value) => !value)}
          >
            {showHidden ? 'Hide' : 'Show'} {hidden.length} unavailable
          </button>
        ) : null}
      </div>
      )}
    </Drawer>
  );
}
