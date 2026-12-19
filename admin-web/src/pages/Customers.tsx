import { useEffect, useMemo, useState } from 'react';
import { Icon } from '../components/Icon';
import {
  Avatar,
  Button,
  EmptyState,
  Field,
  KpiCard,
  Modal,
  PageHeader,
  SectionCard,
  StatusChip,
} from '../components/ui';
import { downloadCsv, formatDate, formatShortDate, ugx } from '../lib/format';
import { staffApi } from '../lib/staff-api';
import {
  isActiveChat,
  loadCustomerChat,
  startSupportChat,
  type CustomerChat,
  type SupportCategory,
} from '../lib/support';
import type { Booking, Customer } from '../types';

const firstName = (name: string) => name.trim().split(/\s+/)[0] || 'there';

export function CustomersPage({
  customers,
  bookings,
  notify,
  onOpenChat,
  focus,
  onFocusHandled,
}: {
  customers: Customer[];
  bookings: Booking[];
  notify: (message: string) => void;
  onOpenChat: (conversationId: string) => void;
  focus?: { page: string; id: string } | null;
  onFocusHandled?: () => void;
}) {
  const [query, setQuery] = useState('');
  const [segment, setSegment] = useState('All segments');
  const [status, setStatus] = useState('All statuses');
  // Phone verification is a different axis from the customer status: a walk-in can be
  // an active customer whose number the owner never proved.
  const [verification, setVerification] = useState('All numbers');
  const [selected, setSelected] = useState<Customer | null>(null);

  useEffect(() => {
    if (!focus || focus.page !== 'customers' || !focus.id) return;
    const customer = customers.find((item) => item.id === focus.id);
    if (customer) {
      setSelected(customer);
      onFocusHandled?.();
    }
  }, [focus, customers, onFocusHandled]);
  const [clearingPhone, setClearingPhone] = useState(false);

  // undefined = the chat for this customer is still loading.
  const [chat, setChat] = useState<CustomerChat | undefined>(undefined);
  const [composing, setComposing] = useState(false);
  const [draft, setDraft] = useState('');
  const [category, setCategory] = useState<SupportCategory>('other');
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  useEffect(() => {
    if (!selected) return;
    let alive = true;
    setChat(undefined);
    setComposing(false);
    setDraft('');
    setStartError(null);
    if (!selected.hasAppAccount) {
      setChat(null);
      return;
    }
    loadCustomerChat(selected.id)
      .then((found) => {
        if (alive) setChat(found);
      })
      .catch(() => {
        if (alive) setChat(null);
      });
    return () => {
      alive = false;
    };
  }, [selected]);

  const startChat = async () => {
    if (!selected || !draft.trim() || starting) return;
    setStarting(true);
    setStartError(null);
    try {
      const result = await startSupportChat(selected.id, draft.trim(), category);
      notify(
        result.sent
          ? `Chat started with ${selected.name}.`
          : `${selected.name} already has an active chat.`,
      );
      onOpenChat(result.conversationId);
    } catch (error) {
      setStartError(error instanceof Error ? error.message : 'Could not start the chat.');
    } finally {
      setStarting(false);
    }
  };

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return customers.filter((customer) => {
      const matchesQuery =
        !term ||
        [customer.name, customer.phone, customer.email, customer.area]
          .join(' ')
          .toLowerCase()
          .includes(term);
      const matchesSegment = segment === 'All segments' || customer.segment === segment;
      const matchesStatus = status === 'All statuses' || customer.status === status;
      const matchesVerification =
        verification === 'All numbers' ||
        (verification === 'Verified' ? customer.phoneVerified : !customer.phoneVerified);
      return matchesQuery && matchesSegment && matchesStatus && matchesVerification;
    });
  }, [customers, query, segment, status, verification]);

  /**
   * Support can only clear a number, never set one: the customer then signs in with
   * their password or Google and verifies a new number by SMS. Confirm identity in the
   * support chat first (a recent booking reference and its address).
   */
  const clearPhone = async () => {
    if (!selected) return;
    const confirmed = window.confirm(
      `Clear the number on ${selected.name}'s account? They will not receive sign-in or recovery codes until they verify a new number.`,
    );
    if (!confirmed) return;
    setClearingPhone(true);
    try {
      await staffApi.clearCustomerPhone(selected.id);
      setSelected({ ...selected, phoneVerified: false });
      notify('Phone number cleared. The customer can verify a new one.');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not clear that number.');
    } finally {
      setClearingPhone(false);
    }
  };

  const totalSpend = customers.reduce((sum, customer) => sum + customer.spend, 0);
  const repeatCustomers = customers.filter((customer) => customer.bookings > 1).length;
  const atRisk = customers.filter((customer) => customer.status === 'At risk').length;

  const exportRows = () => {
    downloadCsv('gabfix-customers-2026-11-20.csv', [
      ['Customer', 'Phone', 'Email', 'Area', 'Segment', 'Bookings', 'Spend UGX', 'Last booking', 'Status'],
      ...customers.map((customer) => [
        customer.name,
        customer.phone,
        customer.email,
        customer.area,
        customer.segment,
        customer.bookings,
        customer.spend,
        customer.lastBooking,
        customer.status,
      ]),
    ]);
  };

  const customerBookings = selected
    ? bookings.filter((booking) => booking.customerId === selected.id)
    : [];

  return (
    <div className="page">
      <PageHeader
        eyebrow="Relationships"
        title="Customers"
        subtitle="Know who books often, who has gone quiet and who needs a hand."
        actions={
          <>
            <Button icon="download" onClick={exportRows}>
              Export CSV
            </Button>
            <Button variant="primary" icon="promos" onClick={() => notify('Offer campaign builder is not connected yet.')}>
              New offer
            </Button>
          </>
        }
      />

      <div className="kpis">
        <KpiCard
          label="Customers"
          value={String(customers.length)}
          detail="Active accounts in the local sample"
          icon="customers"
        />
        <KpiCard
          label="Repeat rate"
          value={`${Math.round((repeatCustomers / customers.length) * 100)}%`}
          detail={`${repeatCustomers} booked more than once`}
          trend="up"
          trendLabel="4.0%"
          icon="refresh"
          tone="blue"
        />
        <KpiCard
          label="Lifetime spend"
          value={ugx(totalSpend)}
          detail="Across the sample accounts"
          icon="payments"
          tone="yellow"
        />
        <KpiCard
          label="At risk"
          value={String(atRisk)}
          detail="No booking in the last 21 days"
          icon="alert"
          tone="rose"
        />
      </div>

      <SectionCard>
        <div className="filter-bar">
          <label className="search-field">
            <Icon name="search" size={16} />
            <span className="sr-only">Search customers</span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search name, phone, email or area"
            />
          </label>
          <label className="select-field">
            <span className="sr-only">Segment</span>
            <select value={segment} onChange={(event) => setSegment(event.target.value)}>
              <option>All segments</option>
              <option>Residential</option>
              <option>Office</option>
            </select>
          </label>
          <label className="select-field">
            <span className="sr-only">Status</span>
            <select value={status} onChange={(event) => setStatus(event.target.value)}>
              <option>All statuses</option>
              <option>Active</option>
              <option>New</option>
              <option>At risk</option>
            </select>
          </label>
          <label className="select-field">
            <span className="sr-only">Phone number</span>
            <select value={verification} onChange={(event) => setVerification(event.target.value)}>
              <option>All numbers</option>
              <option>Verified</option>
              <option>Unverified</option>
            </select>
          </label>
        </div>

        {filtered.length ? (
          <div className="table-scroll" role="region" aria-label="Customers" tabIndex={0}>
            <table className="table">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Area</th>
                  <th>Segment</th>
                  <th className="align-right">Bookings</th>
                  <th className="align-right">Lifetime spend</th>
                  <th>Last booking</th>
                  <th>Status</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {filtered.map((customer) => (
                  <tr key={customer.id}>
                    <td>
                      <div className="cell-person">
                        <Avatar name={customer.name} tone="#E8F6EE" size="sm" />
                        <span>
                          <strong>{customer.name}</strong>
                          <small>
                            {customer.phone} · {customer.email}{' '}
                            <StatusChip
                              label={customer.phoneVerified ? 'Verified' : 'Unverified'}
                              tone={customer.phoneVerified ? 'success' : 'warning'}
                            />
                          </small>
                        </span>
                      </div>
                    </td>
                    <td>{customer.area}</td>
                    <td>{customer.segment}</td>
                    <td className="align-right">{customer.bookings}</td>
                    <td className="align-right nowrap">{ugx(customer.spend)}</td>
                    <td className="nowrap">{formatShortDate(customer.lastBooking)}</td>
                    <td><StatusChip label={customer.status} /></td>
                    <td className="align-right">
                      <button
                        type="button"
                        className="icon-btn small"
                        aria-label={`View ${customer.name}`}
                        onClick={() => setSelected(customer)}
                      >
                        <Icon name="chevronRight" size={16} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            icon="customers"
            title="No customers found"
            detail="Try another name, area or segment."
            action={
              <Button
                onClick={() => {
                  setQuery('');
                  setSegment('All segments');
                  setStatus('All statuses');
                }}
              >
                Clear filters
              </Button>
            }
          />
        )}
      </SectionCard>

      <Modal
        open={Boolean(selected)}
        title={selected?.name ?? 'Customer'}
        description={selected ? `${selected.id} · ${selected.area} · ${selected.segment}` : undefined}
        onClose={() => setSelected(null)}
        wide
        footer={
          <>
            <Button onClick={() => setSelected(null)}>Close</Button>
            {selected ? (
              chat === undefined ? (
                <Button disabled>Checking chat…</Button>
              ) : !selected.hasAppAccount ? (
                <Button icon="messages" disabled title="This customer has no app account.">
                  Start chat
                </Button>
              ) : isActiveChat(chat) ? (
                <Button icon="messages" onClick={() => onOpenChat(chat.id)}>
                  Open chat
                </Button>
              ) : (
                <Button
                  variant="primary"
                  icon="messages"
                  disabled={composing}
                  onClick={() => setComposing(true)}
                >
                  Start chat
                </Button>
              )
            ) : null}
            <Button
              variant="secondary"
              icon="bell"
              onClick={() => {
                if (selected) notify(`Follow-up message queued for ${selected.name}.`);
                setSelected(null);
              }}
            >
              Send follow-up
            </Button>
          </>
        }
      >
        {selected ? (
          <div className="customer-detail">
            <div className="customer-summary">
              <div>
                <span>Phone</span>
                <strong>{selected.phone}</strong>
              </div>
              <div>
                <span>Email</span>
                <strong>{selected.email}</strong>
              </div>
              <div>
                <span>Phone</span>
                <strong>
                  {selected.phone || '—'}{' '}
                  <StatusChip
                    label={selected.phoneVerified ? 'Verified' : 'Unverified'}
                    tone={selected.phoneVerified ? 'success' : 'warning'}
                  />
                </strong>
              </div>
              <div>
                <span>Lifetime spend</span>
                <strong>{ugx(selected.spend)}</strong>
              </div>
              <div>
                <span>Bookings</span>
                <strong>{selected.bookings}</strong>
              </div>
              <div>
                <span>Last booking</span>
                <strong>{formatDate(selected.lastBooking)}</strong>
              </div>
              <div>
                <span>Status</span>
                <StatusChip label={selected.status} />
              </div>
            </div>
            {!selected.hasAppAccount ? (
              <p className="muted-small">
                This customer has no app account, so they cannot receive a chat.
              </p>
            ) : null}
            {selected.hasAppAccount ? (
              <div className="customer-phone-actions">
                <p className="muted-small">
                  Only the customer can set a number: they verify it with an SMS code. Support
                  can clear a lost or wrong one so they can verify a new one.
                </p>
                <Button
                  variant="secondary"
                  disabled={clearingPhone}
                  onClick={() => void clearPhone()}>
                  {clearingPhone ? 'Clearing…' : 'Clear phone number'}
                </Button>
              </div>
            ) : null}
            {composing ? (
              <section className="start-chat">
                <Field
                  label="First message"
                  hint={`Sent to ${selected.name} in the app’s Help chat.`}
                  htmlFor="customer-chat-draft"
                >
                  <textarea
                    id="customer-chat-draft"
                    className="textarea"
                    rows={4}
                    autoFocus
                    maxLength={1000}
                    value={draft}
                    placeholder={`Hi ${firstName(selected.name)}, this is Gabfix support. …`}
                    onChange={(event) => setDraft(event.target.value)}
                  />
                </Field>
                <Field label="Topic" htmlFor="customer-chat-topic">
                  <select
                    id="customer-chat-topic"
                    className="text-input"
                    value={category}
                    onChange={(event) => setCategory(event.target.value as SupportCategory)}
                  >
                    <option value="other">General</option>
                    <option value="booking">Booking</option>
                    <option value="payment">Payment</option>
                    <option value="service">Service</option>
                    <option value="account">Account</option>
                  </select>
                </Field>
                {startError ? <p className="form-error">{startError}</p> : null}
                <div className="start-chat-actions">
                  <Button onClick={() => setComposing(false)}>Cancel</Button>
                  <Button
                    variant="primary"
                    disabled={!draft.trim() || starting}
                    onClick={() => void startChat()}
                  >
                    {starting ? 'Sending…' : 'Send and open chat'}
                  </Button>
                </div>
              </section>
            ) : null}
            <h3 className="subhead">Recent bookings</h3>
            {customerBookings.length ? (
              <div className="table-scroll" role="region" aria-label="Customer bookings" tabIndex={0}>
                <table className="table compact-table">
                  <thead>
                    <tr>
                      <th>Booking</th>
                      <th>Service</th>
                      <th>Date</th>
                      <th>Status</th>
                      <th className="align-right">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {customerBookings.map((booking) => (
                      <tr key={booking.id}>
                        <td>{booking.id}</td>
                        <td>{booking.service}</td>
                        <td>{formatShortDate(booking.dateISO)}</td>
                        <td><StatusChip label={booking.status} /></td>
                        <td className="align-right">{ugx(booking.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted-small">No bookings recorded in the local data.</p>
            )}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
