import { useState } from 'react';
import { formatDate, formatShortDate, ugx } from '../lib/format';
import type { Booking, Cleaner } from '../types';
import { Icon } from './Icon';
import { Avatar, Button, Drawer, StatusChip } from './ui';

const inspectionStatusLabels: Record<string, string> = {
  required: 'needs scheduling',
  scheduled: 'booked',
  in_progress: 'in progress',
  submitted: 'report in',
};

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
}: {
  booking: Booking;
  cleaners: Cleaner[];
  onClose: () => void;
  onAssign: (bookingId: string, leadId: string, helperIds: string[]) => void;
  onOpenPayments: (booking: Booking) => void;
}) {
  const initialLead = booking.cleanerId ?? '';
  const initialHelpers = (booking.crew ?? [])
    .filter((member) => member.role === 'Support')
    .map((member) => member.id);
  const [leadId, setLeadId] = useState(initialLead);
  const [helperIds, setHelperIds] = useState<string[]>(initialHelpers);

  const balance = Math.max(booking.total - booking.paid, 0);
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
          <Button onClick={onClose}>Close</Button>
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
          <strong>{ugx(booking.total)}</strong>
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

      {booking.scope ? (
        <div className="detail-section">
          <strong className="detail-section-title">
            Booking details
          </strong>
          <span className="detail-value">{booking.scope.summary}</span>
          {booking.scope.groups?.length ? (
            <div className="detail-groups">
              {booking.scope.groups.map((group) => (
                <div key={group.id} className="detail-group">
                  <span className="detail-group-title">{group.title}</span>
                  <dl className="detail-facts">
                    {group.facts.map((fact, index) => (
                      <div key={`${fact.label}-${index}`} className="detail-fact">
                        <dt>{fact.label}</dt>
                        <dd>{fact.value}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              ))}
            </div>
          ) : booking.scope.facts?.length ? (
            <div className="detail-facts">
              {booking.scope.facts.map((fact) => (
                <span key={fact.label} className="cell-sub">
                  <strong>{fact.label}:</strong> {fact.value}
                </span>
              ))}
            </div>
          ) : null}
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
        <div className="cleaner-picker" role="group" aria-label="Available technicians">
          {cleaners.map((option) => {
            const isLead = leadId === option.id;
            const isHelper = helperIds.includes(option.id);
            const isSelected = isLead || isHelper;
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
                    cursor: option.available || isSelected ? 'pointer' : 'not-allowed',
                    display: 'flex',
                    gap: 8,
                    alignItems: 'center',
                    flex: 1,
                  }}
                  onClick={() => toggleMember(option.id)}
                  disabled={!option.available && !isSelected}
                >
                  <Avatar name={option.name} tone={option.tone} />
                  <span className="cleaner-option-main">
                    <strong>{option.name}</strong>
                    <span>
                      {option.area} · {option.rating.toFixed(1)} rating
                    </span>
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
                  <StatusChip label={option.available ? 'Available' : 'Unavailable'} />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </Drawer>
  );
}
