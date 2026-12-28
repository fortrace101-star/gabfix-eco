import { useCallback, useEffect, useMemo, useState } from 'react';
import { Icon } from '../components/Icon';
import {
  Button,
  EmptyState,
  Field,
  KpiCard,
  Modal,
  PageHeader,
  SectionCard,
  StatusChip,
} from '../components/ui';
import type { AdminUser } from '../lib/auth';
import {
  decideCancellation,
  loadApprovalsQueue,
  type ApprovalsQueue,
  type CancellationRequest,
} from '../lib/approvals';
import { formatDateTime, ugx } from '../lib/format';

type Decision =
  | { kind: 'decide'; request: CancellationRequest; approve: boolean }
  | null;

const bookingStatusLabels: Record<string, string> = {
  requested: 'Requested',
  awaiting_confirmation: 'Awaiting confirmation',
  confirmed: 'Confirmed',
  scheduled: 'Scheduled',
  on_the_way: 'On the way',
  in_progress: 'In progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

const ageInDays = (iso: string): number => {
  if (!iso) return 0;
  const days = (Date.now() - new Date(iso).getTime()) / 86_400_000;
  return days < 0 ? 0 : Math.floor(days);
};

export function ApprovalsPage({
  user,
  notify,
  refreshKey,
}: {
  user: AdminUser;
  notify: (message: string) => void;
  refreshKey?: number;
}) {
  const [queue, setQueue] = useState<ApprovalsQueue | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [decision, setDecision] = useState<Decision>(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setQueue(await loadApprovalsQueue());
      setError(null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not read the decision queue.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh, refreshKey]);

  const canDecide = user.role === 'admin' || user.role === 'operations';
  const cancellations = queue?.cancellations ?? [];

  const term = search.trim().toLowerCase();
  const matches = (values: string[]): boolean =>
    term === '' || values.join(' ').toLowerCase().includes(term);
  const visibleCancellations = useMemo(
    () =>
      cancellations.filter((request) =>
        matches([
          request.bookingReference,
          request.customerName,
          request.phone,
          request.reason,
          request.serviceName,
        ]),
      ),
    // `matches` only depends on the search term above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cancellations, term],
  );

  const oldest = cancellations.reduce((days, request) => Math.max(days, ageInDays(request.createdAt)), 0);

  const openDecision = (next: Decision) => {
    setDecision(next);
    setNote('');
    setFormError('');
  };

  const submit = async () => {
    if (!decision) return;
    setFormError('');
    setSaving(true);
    try {
      await decideCancellation(decision.request.id, decision.approve, note);
      notify(
        decision.approve
          ? `${decision.request.bookingReference} cancelled as requested.`
          : `Cancellation of ${decision.request.bookingReference} declined.`,
      );
      setDecision(null);
      await refresh();
    } catch (decisionError) {
      setFormError(decisionError instanceof Error ? decisionError.message : 'That decision failed.');
    } finally {
      setSaving(false);
    }
  };

  const modalTitle = (): string => {
    if (!decision) return '';
    return decision.approve
      ? `Approve cancellation · ${decision.request.bookingReference}`
      : `Decline cancellation · ${decision.request.bookingReference}`;
  };

  const modalDescription = (): string => {
    if (!decision) return '';
    return decision.approve
      ? 'Approving cancels the booking and closes the request. The requester sees the decision.'
      : 'Declining leaves the booking as it is and closes the request.';
  };

  return (
    <div className="page">
      <PageHeader
        eyebrow="Operations"
        title="Approvals"
        subtitle="Cancellations raised by the desk need a decision. Fixed-price bookings confirm at once, and quote bookings confirm when the customer accepts a price."
        actions={
          <Button icon="refresh" disabled={loading} onClick={() => void refresh()}>
            {loading ? 'Refreshing…' : 'Reload'}
          </Button>
        }
      />

      <div className="kpis">
        <KpiCard
          label="Cancellation requests"
          value={String(cancellations.length)}
          detail="Raised by customer relations or sales"
          icon="alert"
          tone="rose"
        />
        <KpiCard
          label="Oldest waiting"
          value={oldest === 0 ? 'Today' : `${oldest} day${oldest === 1 ? '' : 's'}`}
          detail="How long the longest waiting request needs a decision"
          icon="clock"
        />
      </div>

      {error ? (
        <section className="card restricted" role="alert">
          <h2>Could not load the decision queue</h2>
          <p>{error}</p>
          <Button variant="primary" onClick={() => void refresh()}>
            Try again
          </Button>
        </section>
      ) : null}

      <div className="filter-bar">
        <label className="search-field">
          <Icon name="search" size={15} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search reference, customer, service or area"
            aria-label="Search the decision queue"
          />
        </label>
        <span className="filter-note">
          {visibleCancellations.length} decision{visibleCancellations.length === 1 ? '' : 's'} waiting
        </span>
      </div>

      {!canDecide ? (
        <section className="card restricted" role="alert">
          <h2>Decisions are for managers</h2>
          <p>
            Your role can raise cancellation requests, but only a manager or the owner can approve
            or decline them.
          </p>
        </section>
      ) : null}

      <SectionCard
        title="Cancellation requests"
        meta="Approving cancels the booking; declining keeps it and closes the request"
      >
        {loading && !queue ? (
          <p className="page-loading" role="status">
            Loading decisions…
          </p>
        ) : visibleCancellations.length === 0 ? (
          <EmptyState
            icon="check"
            title="Nothing to decide"
            detail={
              cancellations.length === 0
                ? 'Customer relations and sales raise cancellations here when a confirmed job has to change.'
                : 'No request matches this search.'
            }
          />
        ) : (
          <div className="table-scroll" role="region" aria-label="Cancellation requests" tabIndex={0}>
            <table className="table" aria-label="Cancellation requests">
              <thead>
                <tr>
                  <th>Booking</th>
                  <th>Customer</th>
                  <th>Reason</th>
                  <th>Requested</th>
                  <th>Booking status</th>
                  <th className="align-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleCancellations.map((request) => (
                  <tr key={request.id}>
                    <td>
                      <span className="cell-main">
                        <strong>{request.bookingReference}</strong>
                        <span className="cell-sub">
                          {request.serviceName} · {formatDateTime(request.scheduledStart)}
                        </span>
                      </span>
                    </td>
                    <td>
                      <span className="cell-main">
                        <strong>{request.customerName}</strong>
                        <span className="cell-sub">
                          {request.phone || 'No phone'} · {ugx(request.total)}
                        </span>
                      </span>
                    </td>
                    <td>
                      <span className="cell-main">
                        <strong>{request.reason}</strong>
                        <span className="cell-sub">
                          {request.requestedBy
                            ? (queue?.requesterNames[request.requestedBy] ?? 'Desk')
                            : 'Desk'}
                        </span>
                      </span>
                    </td>
                    <td className="nowrap">{formatDateTime(request.createdAt)}</td>
                    <td>
                      <StatusChip
                        label={bookingStatusLabels[request.bookingStatus] ?? request.bookingStatus}
                        tone="neutral"
                      />
                    </td>
                    <td>
                      <div className="row-actions">
                        <Button
                          className="btn-small"
                          variant="primary"
                          disabled={!canDecide}
                          onClick={() => openDecision({ kind: 'decide', request, approve: true })}
                        >
                          Approve
                        </Button>
                        <Button
                          className="btn-small"
                          disabled={!canDecide}
                          onClick={() => openDecision({ kind: 'decide', request, approve: false })}
                        >
                          Decline
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      <Modal
        open={decision !== null}
        title={modalTitle()}
        description={modalDescription()}
        onClose={() => setDecision(null)}
        footer={
          <>
            <Button onClick={() => setDecision(null)}>Close</Button>
            <Button
              variant={decision?.approve ? 'danger' : 'primary'}
              icon="check"
              disabled={saving}
              onClick={() => void submit()}
            >
              {saving
                ? 'Saving…'
                : decision?.approve
                  ? 'Approve cancellation'
                  : 'Decline request'}
            </Button>
          </>
        }
      >
        {decision ? (
          <div className="quote-detail">
            <div className="quote-facts">
              <div>
                <span>Booking</span>
                <strong>{decision.request.bookingReference}</strong>
                <small>{formatDateTime(decision.request.scheduledStart)}</small>
              </div>
              <div>
                <span>Customer</span>
                <strong>{decision.request.customerName}</strong>
                <small>{decision.request.phone || 'No phone'}</small>
              </div>
              <div>
                <span>Reason given</span>
                <strong>{decision.request.reason}</strong>
                <small>
                  {decision.request.requestedBy
                    ? (queue?.requesterNames[decision.request.requestedBy] ?? 'Desk')
                    : 'Desk'}
                </small>
              </div>
              <div>
                <span>Current status</span>
                <StatusChip
                  label={
                    bookingStatusLabels[decision.request.bookingStatus] ?? decision.request.bookingStatus
                  }
                  tone="neutral"
                />
                <small>{ugx(decision.request.total)}</small>
              </div>
            </div>
            <div className="form-grid">
              <Field label="Decision note" hint="Optional; recorded on the request">
                <textarea
                  className="textarea"
                  rows={3}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                />
              </Field>
            </div>
            {formError ? (
              <p className="form-error">
                <Icon name="alert" size={14} />
                {formError}
              </p>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
