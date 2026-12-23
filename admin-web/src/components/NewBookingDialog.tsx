import { useEffect, useState } from 'react';
import { ugx } from '../lib/format';
import { staffApi } from '../lib/staff-api';
import { supabase } from '../lib/supabase';
import { Button, Drawer } from './ui';

type ServiceItemOption = {
  id: string;
  name: string;
  price: number;
  durationMinutes: number;
  maxQuantity: number;
};

type ServiceOption = {
  id: string;
  slug: string;
  name: string;
  pricingType: string;
  itemsTitle: string | null;
  items: ServiceItemOption[];
};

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
  const [itemCounts, setItemCounts] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      supabase
        .from('services')
        .select('id, slug, name, pricing_type, items_title')
        .eq('active', true)
        .order('name'),
      supabase
        .from('service_options')
        .select('id, service_id, name, price, duration_minutes, max_quantity, display_order')
        .eq('active', true)
        .order('display_order')
        .order('name'),
    ]).then(([servicesRes, optionsRes]) => {
      if (cancelled) return;
      const loadError = servicesRes.error ?? optionsRes.error;
      if (loadError) {
        setServicesError(loadError.message);
        return;
      }
      const optionsByService = new Map<string, ServiceItemOption[]>();
      for (const row of optionsRes.data ?? []) {
        const list = optionsByService.get(row.service_id) ?? [];
        list.push({
          id: row.id,
          name: row.name,
          price: Number(row.price ?? 0),
          durationMinutes: row.duration_minutes,
          maxQuantity: row.max_quantity,
        });
        optionsByService.set(row.service_id, list);
      }
      const rows: ServiceOption[] = (servicesRes.data ?? []).map((row) => ({
        id: row.id,
        slug: row.slug ?? row.id,
        name: row.name,
        pricingType: row.pricing_type,
        itemsTitle: row.items_title ?? null,
        items: row.pricing_type === 'fixed' ? (optionsByService.get(row.id) ?? []) : [],
      }));
      setServices(rows);
      if (rows.length && !serviceSlug) setServiceSlug(rows[0].slug);
    });
    return () => {
      cancelled = true;
    };
    // Load the list once when the drawer opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedService = services.find((service) => service.slug === serviceSlug) ?? null;
  const itemOptions = selectedService?.items ?? [];
  const itemTotal = itemOptions.reduce(
    (sum, item) => sum + item.price * (itemCounts[item.id] ?? 0),
    0,
  );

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
    const pickedItems = itemOptions
      .map((item) => ({ optionId: item.id, quantity: itemCounts[item.id] ?? 0 }))
      .filter((pick) => pick.quantity > 0);
    if (itemOptions.length > 0 && pickedItems.length === 0) {
      setError('Choose at least one item for this service.');
      return;
    }

    setBusy(true);
    try {
      const result = await staffApi.createBooking({
        customerName: name,
        customerPhone: phone,
        serviceSlug,
        items:
          pickedItems.length > 0
            ? [{ serviceId: serviceSlug, quantity: 1, options: pickedItems }]
            : undefined,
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
            onChange={(event) => {
              setServiceSlug(event.target.value);
              setItemCounts({});
            }}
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
        {itemOptions.length > 0 ? (
          <div className="form-field" style={{ gridColumn: '1 / -1' }}>
            <span>{selectedService?.itemsTitle?.trim() || 'Choose your items'}</span>
            <div style={{ display: 'grid', gap: 8, marginTop: 6 }}>
              {itemOptions.map((item) => (
                <div
                  key={item.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 12,
                    border: '1px solid #DDE5DF',
                    borderRadius: 12,
                    padding: 10,
                  }}>
                  <div>
                    <strong>{item.name}</strong>
                    <div style={{ fontSize: 12, color: '#5F6F65' }}>
                      {ugx(item.price)} · {item.durationMinutes} min
                    </div>
                  </div>
                  <input
                    type="number"
                    className="text-input"
                    style={{ width: 90 }}
                    min={0}
                    max={item.maxQuantity}
                    value={itemCounts[item.id] ?? 0}
                    onChange={(event) => {
                      const next = Math.max(
                        0,
                        Math.min(item.maxQuantity, Math.floor(Number(event.target.value) || 0)),
                      );
                      setItemCounts((current) => ({ ...current, [item.id]: next }));
                    }}
                  />
                </div>
              ))}
            </div>
            <p className="field-note">
              Pick at least one item. The desk prices this booking from the items.
              {itemTotal > 0 ? ` Items total: ${ugx(itemTotal)}.` : ''}
            </p>
          </div>
        ) : null}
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
