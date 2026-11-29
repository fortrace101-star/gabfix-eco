import { useEffect, useMemo, useState } from 'react';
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
  Toggle,
} from '../components/ui';
import { loadCatalogue, type CatalogueCategory, type CatalogueService } from '../lib/catalogue';
import { downloadCsv, formatDate, ugx } from '../lib/format';
import type { NewPromoInput } from '../lib/queries';
import type { Promo, PromoScope } from '../types';

type NewPromo = NewPromoInput;

const emptyPromo: NewPromo = {
  code: '',
  title: '',
  caption: '',
  kind: 'percent',
  value: 10,
  limit: 100,
  expires: '2026-12-31',
  scope: 'all',
  serviceCategory: '',
  serviceSlugs: [],
  showOnDashboard: true,
};

const scopeLabels: Record<PromoScope, string> = {
  all: 'All services',
  category: 'One category',
  services: 'Specific services',
};

export function PromosPage({
  promos,
  onToggle,
  onToggleDashboard,
  onCreate,
  notify,
}: {
  promos: Promo[];
  onToggle: (id: string) => void;
  onToggleDashboard: (id: string) => void;
  onCreate: (promo: NewPromo) => void;
  notify: (message: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<NewPromo>(emptyPromo);
  const [error, setError] = useState('');
  const [categories, setCategories] = useState<CatalogueCategory[]>([]);
  const [services, setServices] = useState<CatalogueService[]>([]);

  // The scope picker needs the live catalogue; load it once when the page opens.
  useEffect(() => {
    let cancelled = false;
    loadCatalogue()
      .then((catalogue) => {
        if (cancelled) return;
        setCategories(catalogue.categories);
        setServices(catalogue.services);
      })
      .catch(() => {
        /* The form still saves an all-services code if the catalogue cannot load. */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const categoryName = (slug?: string) =>
    categories.find((category) => category.slug === slug)?.name ?? slug ?? '';
  const serviceName = (slug: string) => services.find((service) => service.slug === slug)?.name ?? slug;

  const scopeLabel = (promo: Promo): string => {
    if (promo.scope === 'category') return categoryName(promo.serviceCategory) || 'One category';
    if (promo.scope === 'services') {
      const slugs = promo.serviceSlugs ?? [];
      if (slugs.length === 0) return 'No services';
      return slugs.length === 1 ? serviceName(slugs[0]!) : `${slugs.length} services`;
    }
    return 'All services';
  };

  const toggleService = (slug: string, checked: boolean) => {
    setForm((current) => ({
      ...current,
      serviceSlugs: checked
        ? Array.from(new Set([...current.serviceSlugs, slug]))
        : current.serviceSlugs.filter((entry) => entry !== slug),
    }));
    setError('');
  };

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return promos.filter((promo) => !term || promo.code.toLowerCase().includes(term));
  }, [promos, query]);

  const active = promos.filter((promo) => promo.active).length;
  const redemptions = promos.reduce((sum, promo) => sum + promo.uses, 0);
  const discountGiven = promos.reduce(
    (sum, promo) => sum + (promo.kind === 'fixed' ? promo.value * promo.uses : 0),
    0,
  );
  const expiring = promos.filter(
    (promo) => promo.active && promo.expires <= '2026-12-04' && promo.expires >= '2026-11-20',
  ).length;

  const exportRows = () => {
    downloadCsv('gabfix-promos-2026-11-20.csv', [
      ['Code', 'Type', 'Value', 'Uses', 'Limit', 'Expires', 'Active'],
      ...promos.map((promo) => [
        promo.code,
        promo.kind,
        promo.value,
        promo.uses,
        promo.limit,
        promo.expires,
        promo.active ? 'Yes' : 'No',
      ]),
    ]);
  };

  const submit = () => {
    const code = form.code.trim().toUpperCase();
    if (!code) {
      setError('Enter a promo code.');
      return;
    }
    if (!form.title.trim()) {
      setError('Enter a customer-facing title.');
      return;
    }
    if (promos.some((promo) => promo.code === code)) {
      setError('That code already exists.');
      return;
    }
    if (!form.value || form.value <= 0 || (form.kind === 'percent' && form.value > 100)) {
      setError('Enter a value between 1 and 100 for a percentage discount.');
      return;
    }
    if (!form.expires) {
      setError('Choose an expiry date.');
      return;
    }
    if (form.scope === 'category' && !form.serviceCategory) {
      setError('Choose the category this code applies to.');
      return;
    }
    if (form.scope === 'services' && form.serviceSlugs.length === 0) {
      setError('Tick at least one service this code applies to.');
      return;
    }
    onCreate({
      code,
      title: form.title.trim(),
      caption: form.caption.trim(),
      kind: form.kind,
      value: form.value,
      limit: form.limit,
      expires: form.expires,
      scope: form.scope,
      serviceCategory: form.scope === 'category' ? form.serviceCategory : '',
      serviceSlugs: form.scope === 'services' ? form.serviceSlugs : [],
      showOnDashboard: form.showOnDashboard,
    });
    setOpen(false);
    setForm(emptyPromo);
    setError('');
  };

  const copy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      notify(`${code} copied.`);
    } catch {
      notify(`Could not copy ${code}. Select the code manually.`);
    }
  };

  return (
    <div className="page">
      <PageHeader
        eyebrow="Growth"
        title="Promos"
        subtitle="Codes, caps and expiry windows. Keep an eye on what is actually being used."
        actions={
          <>
            <Button icon="download" onClick={exportRows}>
              Export CSV
            </Button>
            <Button variant="primary" icon="plus" onClick={() => setOpen(true)}>
              New promo
            </Button>
          </>
        }
      />

      <div className="kpis">
        <KpiCard
          label="Active codes"
          value={String(active)}
          detail={`${promos.length} total campaigns`}
          icon="promos"
        />
        <KpiCard
          label="Redemptions"
          value={String(redemptions)}
          detail="Across all local campaigns"
          trend="up"
          trendLabel="18.2%"
          icon="check"
          tone="blue"
        />
        <KpiCard
          label="Fixed discounts given"
          value={ugx(discountGiven)}
          detail="Fixed-value campaigns only"
          icon="payments"
          tone="yellow"
        />
        <KpiCard
          label="Expiring in 14 days"
          value={String(expiring)}
          detail="Active codes nearing expiry"
          icon="clock"
          tone="rose"
        />
      </div>

      <SectionCard>
        <div className="filter-bar">
          <label className="search-field">
            <Icon name="search" size={16} />
            <span className="sr-only">Search promo codes</span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search promo code"
            />
          </label>
          <span className="filter-note">
            <Icon name="check" size={14} /> Codes are validated by the booking API at checkout.
          </span>
        </div>

        {filtered.length ? (
          <div className="table-scroll" role="region" aria-label="Promo codes" tabIndex={0}>
            <table className="table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Discount</th>
                  <th>Redemptions</th>
                  <th>Expiry</th>
                  <th>Status</th>
                  <th>Live</th>
                  <th>App carousel</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {filtered.map((promo) => {
                  const usage = Math.min((promo.uses / promo.limit) * 100, 100);
                  const expiringSoon = promo.expires <= '2026-12-04' && promo.active;
                  return (
                    <tr key={promo.id}>
                      <td>
                        <button
                          type="button"
                          className="code-chip"
                          onClick={() => copy(promo.code)}
                          title="Copy promo code"
                        >
                          {promo.code}
                          <Icon name="external" size={12} />
                        </button>
                      </td>
                      <td className="nowrap">
                        {promo.kind === 'percent' ? `${promo.value}%` : ugx(promo.value)}
                        <div className="cell-sub">{scopeLabel(promo)}</div>
                      </td>
                      <td>
                        <div className="usage-cell">
                          <span>{promo.uses} / {promo.limit}</span>
                          <div className="usage-track" aria-hidden="true">
                            <span style={{ width: `${usage}%` }} />
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className={expiringSoon ? 'expiry-soon' : undefined}>
                          {formatDate(promo.expires)}
                        </span>
                      </td>
                      <td>
                        <StatusChip
                          label={promo.active ? 'Active' : 'Paused'}
                          tone={promo.active ? 'success' : 'neutral'}
                        />
                      </td>
                      <td>
                        <Toggle
                          checked={promo.active}
                          onChange={() => onToggle(promo.id)}
                          label={`${promo.active ? 'Pause' : 'Activate'} ${promo.code}`}
                        />
                      </td>
                      <td>
                        <Toggle
                          checked={!!promo.showOnDashboard}
                          onChange={() => onToggleDashboard(promo.id)}
                          label={
                            promo.showOnDashboard
                              ? `Hide ${promo.code} from the app carousel`
                              : `Show ${promo.code} in the app carousel`
                          }
                        />
                      </td>
                      <td className="align-right">
                        <Button className="btn-small" icon="external" onClick={() => copy(promo.code)}>
                          Copy
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            icon="promos"
            title="No promo codes found"
            detail="Try another code, or start a new campaign."
            action={<Button variant="primary" icon="plus" onClick={() => setOpen(true)}>New promo</Button>}
          />
        )}
      </SectionCard>

      <Modal
        open={open}
        title="New promo code"
        description="The code is live at checkout as soon as it is created."
        onClose={() => {
          setOpen(false);
          setError('');
        }}
        footer={
          <>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="primary" icon="plus" onClick={submit}>
              Create promo
            </Button>
          </>
        }
      >
        <div className="form-grid">
          <Field label="Customer title" hint="Shown on the app home carousel and promo page">
            <input
              className="text-input"
              value={form.title}
              placeholder="e.g. 20% off your first clean"
              onChange={(event) => {
                setForm({ ...form, title: event.target.value });
                setError('');
              }}
            />
          </Field>
          <Field label="Caption" hint="Optional supporting line">
            <input
              className="text-input"
              value={form.caption}
              placeholder="e.g. New customers · one booking"
              onChange={(event) => setForm({ ...form, caption: event.target.value })}
            />
          </Field>
          <Field label="Promo code" hint="Letters and numbers; spaces are removed">
            <input
              className="text-input"
              value={form.code}
              placeholder="e.g. DECEMBER15"
              onChange={(event) => {
                setForm({ ...form, code: event.target.value.toUpperCase().replace(/\s/g, '') });
                setError('');
              }}
            />
          </Field>
          <Field label="Discount type">
            <select
              className="text-input"
              value={form.kind}
              onChange={(event) => setForm({ ...form, kind: event.target.value as 'percent' | 'fixed' })}
            >
              <option value="percent">Percentage</option>
              <option value="fixed">Fixed UGX amount</option>
            </select>
          </Field>
          <Field label={form.kind === 'percent' ? 'Discount (%)' : 'Discount (UGX)'}>
            <input
              className="text-input"
              type="number"
              min="1"
              max={form.kind === 'percent' ? 100 : undefined}
              value={form.value}
              onChange={(event) => setForm({ ...form, value: Number(event.target.value) })}
            />
          </Field>
          <Field label="Redemption limit" hint="Maximum number of bookings">
            <input
              className="text-input"
              type="number"
              min="1"
              value={form.limit}
              onChange={(event) => setForm({ ...form, limit: Number(event.target.value) })}
            />
          </Field>
          <Field label="Expiry date">
            <input
              className="text-input"
              type="date"
              value={form.expires}
              onChange={(event) => setForm({ ...form, expires: event.target.value })}
            />
          </Field>
          <Field label="Applies to" hint="Every service, one category, or the services you tick">
            <div className="scope-choices" role="radiogroup" aria-label="Promo scope">
              {(Object.keys(scopeLabels) as PromoScope[]).map((scope) => (
                <label
                  key={scope}
                  className={form.scope === scope ? 'scope-choice selected' : 'scope-choice'}
                >
                  <input
                    type="radio"
                    name="promo-scope"
                    value={scope}
                    checked={form.scope === scope}
                    onChange={() => {
                      setForm({ ...form, scope });
                      setError('');
                    }}
                  />
                  {scopeLabels[scope]}
                </label>
              ))}
            </div>
          </Field>
          {form.scope === 'category' ? (
            <Field label="Service category">
              <select
                className="text-input"
                value={form.serviceCategory}
                onChange={(event) => {
                  setForm({ ...form, serviceCategory: event.target.value });
                  setError('');
                }}
              >
                <option value="">Choose a category</option>
                {categories
                  .filter((category) => category.active)
                  .map((category) => (
                    <option key={category.id} value={category.slug}>
                      {category.name}
                    </option>
                  ))}
              </select>
            </Field>
          ) : null}
          {form.scope === 'services' ? (
            <div className="promo-scope-full">
              <Field
                label="Services"
                hint={`${form.serviceSlugs.length} selected; the code applies to these only`}
              >
                {services.length === 0 ? (
                  <p className="field-note">The catalogue is still loading. Try again in a moment.</p>
                ) : (
                  <div className="promo-scope-services">
                    {categories.map((category) => {
                      const items = services.filter(
                        (service) => service.active && service.categoryId === category.id,
                      );
                      if (items.length === 0) return null;
                      return (
                        <div className="promo-scope-group" key={category.id}>
                          <span className="promo-scope-group-name">{category.name}</span>
                          {items.map((service) => (
                            <label className="promo-scope-option" key={service.id}>
                              <input
                                type="checkbox"
                                checked={form.serviceSlugs.includes(service.slug)}
                                onChange={(event) => toggleService(service.slug, event.target.checked)}
                              />
                              <span>{service.name}</span>
                            </label>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                )}
              </Field>
            </div>
          ) : null}
          <Field label="App home carousel" hint="Show this code in the customer app">
            <Toggle
              checked={form.showOnDashboard}
              onChange={(checked) => setForm({ ...form, showOnDashboard: checked })}
              label="Show on the app home carousel"
            />
          </Field>
        </div>
        {error ? <p className="form-error" role="alert">{error}</p> : null}
      </Modal>
    </div>
  );
}
