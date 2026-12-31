import { useEffect, useState } from 'react';
import { ugx } from '../lib/format';
import { staffApi } from '../lib/staff-api';
import { supabase } from '../lib/supabase';
import { Button, Drawer } from './ui';
import { loadFormCatalogue, effectiveDefinition, withServiceItems, loadServiceItems } from '../lib/forms';
import { fieldsOf } from '@mobile/lib/form-schema';
import type { FormSchema } from '@mobile/lib/form-schema';

type ServiceItemOption = {
  id: string;
  name: string;
  price: number;
  durationMinutes: number;
  maxQuantity: number;
  group?: string | null;
};

type ServiceOption = {
  id: string;
  slug: string;
  name: string;
  pricingType: string;
  itemsTitle: string | null;
  bookingMode: 'visit' | 'pickup';
  expressPercent: number;
  items: ServiceItemOption[];
};

type ItemGroup = {
  id: string;
  label: string;
  conditionLabel?: string;
  items: ServiceItemOption[];
};

/** \"9:00 am\" → \"09:00\" for a 24-hour booking start. */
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
  const [groups, setGroups] = useState<ItemGroup[]>([]);
  const [itemSearch, setItemSearch] = useState('');
  const [activeGroup, setActiveGroup] = useState('');
  const [express, setExpress] = useState(false);
  const [hours, setHours] = useState(2);
  const [cleaners, setCleaners] = useState(1);
  const [technicians, setTechnicians] = useState(1);
  const [techniciansEnabled, setTechniciansEnabled] = useState(false);
  const [techniciansMax, setTechniciansMax] = useState(4);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      supabase
        .from('services')
        .select('id, slug, name, pricing_type, items_title, booking_mode, express_percent')
        .eq('active', true)
        .order('name'),
      supabase
        .from('service_options')
        .select('id, service_id, name, price, duration_minutes, max_quantity, display_order, group_name')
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
          group: row.group_name ?? null,
        });
        optionsByService.set(row.service_id, list);
      }
      const rows: ServiceOption[] = (servicesRes.data ?? []).map((row) => ({
        id: row.id,
        slug: row.slug ?? row.id,
        name: row.name,
        pricingType: row.pricing_type,
        itemsTitle: row.items_title ?? null,
        bookingMode: row.booking_mode === 'pickup' ? 'pickup' : 'visit',
        expressPercent: Number(row.express_percent ?? 0),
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

  useEffect(() => {
    if (!selectedService) {
      setGroups([]);
      setTechniciansEnabled(false);
      return;
    }
    let cancelled = false;
    void Promise.all([loadFormCatalogue(), loadServiceItems(selectedService.id)]).then(
      ([catalogue, items]) => {
        if (cancelled) return;
        const owner = catalogue.services.find(
          (service) => service.id === selectedService.id || service.slug === selectedService.slug,
        );
        const definition = owner ? effectiveDefinition(catalogue.definitions, owner) : null;
        const schema: FormSchema | null = definition
          ? withServiceItems(definition.schema, items)
          : null;
        const itemById = new Map(items.map((item) => [item.id, item]));
        const nextGroups: ItemGroup[] = [];
        if (schema) {
          for (const field of fieldsOf(schema)) {
            if (field.type !== 'priced_item_selector') continue;
            const fieldItems = (field.options ?? [])
              .map((option) => {
                const live = itemById.get(option.id);
                if (!live) return null;
                return {
                  id: live.id,
                  name: live.name,
                  price: live.price,
                  durationMinutes: live.durationMinutes,
                  maxQuantity: live.maxQuantity,
                  group: live.group ?? null,
                } as ServiceItemOption;
              })
              .filter((item): item is ServiceItemOption => Boolean(item));
            if (fieldItems.length === 0) continue;
            const conditionLabel =
              field.showIf !== undefined ? String(field.showIf.value ?? '') : undefined;
            nextGroups.push({
              id: field.id,
              label: field.label?.trim() || selectedService.itemsTitle?.trim() || 'Choose your items',
              conditionLabel: conditionLabel && conditionLabel.length > 0 ? conditionLabel : undefined,
              items: fieldItems,
            });
          }
        }
        if (nextGroups.length === 0 && selectedService.items.length > 0) {
          nextGroups.push({
            id: 'items',
            label: selectedService.itemsTitle?.trim() || 'Choose your items',
            items: selectedService.items,
          });
        }
        setGroups(nextGroups);
        const tech = schema?.booking?.details?.technicians;
        setTechniciansEnabled(Boolean(tech?.enabled));
        setTechniciansMax(tech?.max ?? 4);
        setTechnicians(1);
        setItemCounts({});
        setHours(2);
        setCleaners(1);
        setItemSearch('');
        setActiveGroup('');
        setExpress(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [selectedService?.id]);

  const itemOptions = groups.flatMap((group) => group.items);
  const pickup = selectedService?.bookingMode === 'pickup';
  const expressPercent = selectedService?.expressPercent ?? 0;
  const itemGroups = Array.from(
    new Set(itemOptions.map((item) => item.group?.trim() || 'Items')),
  );
  const currentGroup =
    activeGroup && itemGroups.includes(activeGroup) ? activeGroup : (itemGroups[0] ?? '');
  const searchTerm = itemSearch.trim().toLowerCase();
  const visiblePickupItems = itemOptions.filter((item) => {
    const group = item.group?.trim() || 'Items';
    const matchesSearch =
      !searchTerm || `${item.name} ${group}`.toLowerCase().includes(searchTerm);
    const matchesGroup = Boolean(searchTerm) || !currentGroup || group === currentGroup;
    return matchesSearch && matchesGroup;
  });

  const renderItem = (item: ServiceItemOption) => (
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
          {item.group ? ` · ${item.group}` : ''}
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
      const details: Record<string, unknown> = {};
      if (selectedService?.pricingType === 'hourly') {
        details.hours = hours;
        details.cleaners = cleaners;
        details.hoursConfirmed = true;
      }
      if (techniciansEnabled) {
        details.technicians = technicians;
      }
      if (pickup && express && expressPercent > 0) {
        details.express = true;
      }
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
        details: Object.keys(details).length > 0 ? details : undefined,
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

  const hourly = selectedService?.pricingType === 'hourly';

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

        {pickup ? (
          <div className="form-field" style={{ gridColumn: '1 / -1' }}>
            <span>{selectedService?.itemsTitle?.trim() || 'Items'}</span>
            <input
              type="search"
              className="text-input"
              style={{ marginTop: 6 }}
              value={itemSearch}
              placeholder="Search items or groups"
              aria-label="Search laundry items"
              onChange={(event) => setItemSearch(event.target.value)}
            />
            {itemGroups.length > 1 && !searchTerm ? (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                {itemGroups.map((group) => {
                  const selected = group === currentGroup;
                  return (
                    <button
                      key={group}
                      type="button"
                      onClick={() => setActiveGroup(group)}
                      style={{
                        border: selected ? '1px solid #118E45' : '1px solid #DDE5DF',
                        background: selected ? '#118E45' : '#FFFFFF',
                        color: selected ? '#FFFFFF' : '#1A5E2F',
                        borderRadius: 999,
                        padding: '6px 12px',
                        cursor: 'pointer',
                        fontSize: 12,
                        fontWeight: 600,
                      }}>
                      {group}
                    </button>
                  );
                })}
              </div>
            ) : null}
            <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
              {visiblePickupItems.length > 0 ? (
                visiblePickupItems.map(renderItem)
              ) : (
                <p className="field-note">No items match your search.</p>
              )}
            </div>
          </div>
        ) : (
          groups.map((group) => (
            <div className="form-field" style={{ gridColumn: '1 / -1' }} key={group.id}>
              <span>
                {group.label}
                {group.conditionLabel ? ` · ${group.conditionLabel}` : ''}
              </span>
              <div style={{ display: 'grid', gap: 8, marginTop: 6 }}>
                {group.items.map(renderItem)}
              </div>
            </div>
          ))
        )}

        {pickup && expressPercent > 0 ? (
          <div className="form-field" style={{ gridColumn: '1 / -1' }}>
            <span>Express same day (+{expressPercent}%)</span>
            <label
              style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
              <input
                type="checkbox"
                checked={express}
                onChange={(event) => setExpress(event.target.checked)}
              />
              <span>Add {expressPercent}% to the items total for same-day service.</span>
            </label>
          </div>
        ) : null}

        {hourly ? (
          <div className="form-field" style={{ gridColumn: '1 / -1' }}>
            <span>Hours and cleaners</span>
            <div style={{ display: 'flex', gap: 12, marginTop: 6 }}>
              <label className="form-field" style={{ flex: 1 }}>
                <span>Hours</span>
                <input
                  type="number"
                  className="text-input"
                  min={2}
                  max={8}
                  value={hours}
                  onChange={(event) => setHours(Math.min(8, Math.max(2, Math.floor(Number(event.target.value) || 2))))}
                />
              </label>
              <label className="form-field" style={{ flex: 1 }}>
                <span>Cleaners</span>
                <input
                  type="number"
                  className="text-input"
                  min={1}
                  max={4}
                  value={cleaners}
                  onChange={(event) => setCleaners(Math.min(4, Math.max(1, Math.floor(Number(event.target.value) || 1))))}
                />
              </label>
            </div>
          </div>
        ) : null}

        {techniciansEnabled ? (
          <label className="form-field">
            <span>Technicians</span>
            <input
              type="number"
              className="text-input"
              min={1}
              max={techniciansMax}
              value={technicians}
              onChange={(event) =>
                setTechnicians(Math.min(techniciansMax, Math.max(1, Math.floor(Number(event.target.value) || 1))))
              }
            />
          </label>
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
