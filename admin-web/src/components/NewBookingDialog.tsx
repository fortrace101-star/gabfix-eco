import { useEffect, useState } from 'react';
import { staffApi } from '../lib/staff-api';
import { supabase } from '../lib/supabase';
import { Button, Drawer } from './ui';

type ServiceOption = { slug: string; name: string };

/** "9:00 am" → "09:00" for a 24-hour booking start. */
function normalisePhone(value: string): string {
  const digits = value.replace(/\D/g, '');
  if (/^2567\d{8}$/.test(digits)) return `0${digits.slice(3)}`;
  if (/^7\d{8}$/.test(digits)) return `0${digits}`;
  return /^07\d{8}$/.test(digits) ? digits : '';
}

/** Tomorrow's ISO date (YYYY-MM-DD), used as the default booking date. */
function tomorrowISO(): string {
  const day = new Date();
  day.setDate(day.getDate() + 1);
  return day.toLocaleDateString('en-CA');
}

/**
 * S-1: staff create a booking for a customer who may not have the app. The desk
 * sends a name and phone, so the API finds an existing customer by phone or creates
 * an offline profile for them. The booking lands as a request in the Approvals queue.
 */
export function NewBookingDialog({
  onClose,
  onCreated,
  notify,
}: {
  onClose: () => void;
  onCreated: () => void;
  notify: (message: string) => void;
}) {
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [servicesError, setServicesError] = useState<string | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [serviceSlug, setServiceSlug] = useState('');
  const [date, setDate] = useState(tomorrowISO());
  const [time, setTime] = useState('09:00');
  const [street, setStreet] = useState('');
  const [area, setArea] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void supabase
      .from('services')
      .select('slug, name')
      .eq('active', true)
      .order('name')
      .then(({ data, error: loadError }) => {
        if (cancelled) return;
        if (loadError) {
          setServicesError(loadError.message);
          return;
        }
        const rows = (data ?? []) as ServiceOption[];
        setServices(rows);
        if (rows.length && !serviceSlug) setServiceSlug(rows[0].slug);
      });
    return () => {
      cancelled = true;
    };
    // Load the list once when the drawer opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async () => {
    setError(null);
    const name = customerName.trim();
    const phone = normalisePhone(customerPhone);
    const address = street.trim();
    if (name.length < 2) {
      setError('Enter the customer name.');
      return;
    }
    if (!phone) {
      setError('Enter a phone number like 07XXXXXXXX.');
      return;
    }
    if (!serviceSlug) {
      setError('Choose a service.');
      return;
    }
    if (!date || !time) {
      setError('Choose a date and time.');
      return;
    }
    const start = new Date(`${date}T${time}:00+03:00`);
    if (Number.isNaN(start.getTime()) || start.getTime() <= Date.now()) {
      setError('Choose a date and time in the future.');
      return;
    }
    if (address.length < 3) {
      setError('Enter the street address.');
      return;
    }

    setBusy(true);
    try {
      const result = await staffApi.createBooking({
        customerName: name,
        customerPhone: phone,
        serviceSlug,
        location: { street: address, area: area.trim() || undefined },
        scheduledStart: start.toISOString(),
        notes: notes.trim() || undefined,
      });
      notify(`Booking ${result.booking.reference} created. It waits in Approvals.`);
      onCreated();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not create the booking.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer
      open
      title="New booking"
      description="Book for a customer without the app. The request waits in Approvals for confirmation."
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" icon="check" disabled={busy} onClick={() => void submit()}>
            {busy ? 'Creating…' : 'Create booking'}
          </Button>
        </>
      }
    >
      <div className="form-grid">
        <label className="form-field">
          <span>Customer name</span>
          <input
            type="text"
            className="text-input"
            value={customerName}
            onChange={(event) => setCustomerName(event.target.value)}
            placeholder="e.g. Jane Doe"
          />
        </label>
        <label className="form-field">
          <span>Customer phone</span>
          <input
            type="tel"
            className="text-input"
            value={customerPhone}
            onChange={(event) => setCustomerPhone(event.target.value)}
            placeholder="07XX XXX XXX"
          />
        </label>
        <label className="form-field">
          <span>Service</span>
          <select
            className="text-input"
            value={serviceSlug}
            onChange={(event) => setServiceSlug(event.target.value)}
            disabled={!services.length}
          >
            {services.length === 0 ? <option value="">Loading services…</option> : null}
            {services.map((service) => (
              <option key={service.slug} value={service.slug}>
                {service.name}
              </option>
            ))}
          </select>
        </label>
        <label className="form-field">
          <span>Date</span>
          <input
            type="date"
            className="text-input"
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
        </label>
        <label className="form-field">
          <span>Start time</span>
          <input
            type="time"
            className="text-input"
            value={time}
            onChange={(event) => setTime(event.target.value)}
          />
        </label>
        <label className="form-field">
          <span>Street address</span>
          <input
            type="text"
            className="text-input"
            value={street}
            onChange={(event) => setStreet(event.target.value)}
            placeholder="e.g. Plot 14, Acacia Avenue"
          />
        </label>
        <label className="form-field">
          <span>Area</span>
          <input
            type="text"
            className="text-input"
            value={area}
            onChange={(event) => setArea(event.target.value)}
            placeholder="e.g. Ntinda"
          />
        </label>
        <label className="form-field">
          <span>Notes (optional)</span>
          <textarea
            className="text-input"
            rows={3}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
        </label>
      </div>
      {servicesError ? <p className="form-error">{servicesError}</p> : null}
      {error ? <p className="form-error">{error}</p> : null}
    </Drawer>
  );
}
