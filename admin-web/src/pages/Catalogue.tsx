import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import {
  catalogueImageUrl,
  loadCatalogue,
  saveCategory,
  saveCategoryOrder,
  saveService,
  setCategoryActive,
  setServiceActive,
  slugify,
  uploadCatalogueImage,
  type Catalogue,
  type CatalogueCategory,
  type CatalogueService,
  type PricingType,
  type ServiceImageFocus,
} from '../lib/catalogue';
import { BulletListEditor } from '../components/forms/BulletListEditor';
import { ServicePreview } from '../components/forms/ServicePreview';
import { EXTRA_ICON_NAMES } from '@mobile/config/extra-icon-names';
import {
  currentDefinition,
  defaultDefinition,
  loadFormCatalogue,
  publishForm,
  type FormCatalogue,
} from '../lib/forms';
import type { FormSchema } from '@mobile/lib/form-schema';
import { cx, ugx } from '../lib/format';

const pricingLabels: Record<PricingType, string> = {
  fixed: 'Fixed price',
  hourly: 'Hourly',
  quote: 'Request a quote',
};

const priceLabel = (service: CatalogueService): string => {
  if (service.pricingType === 'quote') return 'Quote on inspection';
  if (service.pricingType === 'hourly') return `${ugx(service.price)}/hr`;
  return ugx(service.price);
};

type CategoryDraft = {
  id?: string;
  name: string;
  slug: string;
  description: string;
  imagePath: string | null;
  parentId: string | null;
  displayOrder: string;
  active: boolean;
  slugTouched: boolean;
  /** New categories only: `default` or the id of the category to copy the form from. */
  startFrom: string;
};

type ItemDraft = {
  key: string;
  id?: string;
  name: string;
  description: string;
  groupName: string;
  price: string;
  durationMinutes: string;
  maxQuantity: string;
  active: boolean;
};

type ServiceDraft = {
  id?: string;
  name: string;
  slug: string;
  categoryId: string;
  description: string;
  imagePath: string | null;
  imageFocus: ServiceImageFocus;
  pricingType: PricingType;
  price: string;
  durationMinutes: string;
  itemsTitle: string;
  items: ItemDraft[];
  requiredSkillIds: string[];
  popularRank: string;
  tag: string;
  /** One item per line. */
  includes: string[];
  excludes: string[];
  /** Additional bullets shown with ℹ on the service page */
  highlights: string[];
  /** How it works steps (not edited here; use forms editor for structured content) */
  howItWorks: { title: string; body: string }[];
  /** Before we arrive bullets shown with ☐ on the service page */
  prep: string[];
  /** Hero icon tile (S3). */
  heroIcon: string;
  /** Chips, guarantee banner and footer copy (S10–S14). */
  durationLabel: string;
  areaLabel: string;
  guarantee: string;
  ctaCaption: string;
  ctaLabel: string;
  active: boolean;
  slugTouched: boolean;
  /** New services only: give this service its own copy of the category's form. */
  ownForm: boolean;
};

type Editor = { kind: 'category'; draft: CategoryDraft } | { kind: 'service'; draft: ServiceDraft } | null;

const blankCategoryDraft = (order: number): CategoryDraft => ({
  name: '',
  slug: '',
  description: '',
  imagePath: null,
  parentId: null,
  displayOrder: String(order),
  active: true,
  slugTouched: false,
  startFrom: 'default',
});

const blankServiceDraft = (categoryId: string): ServiceDraft => ({
  name: '',
  slug: '',
  categoryId,
  description: '',
  imagePath: null,
  imageFocus: 'top',
  pricingType: 'fixed',
  price: '',
  durationMinutes: '60',
  itemsTitle: '',
  items: [],
  requiredSkillIds: [],
  popularRank: '',
  tag: '',
  includes: [],
  excludes: [],
  highlights: [],
  howItWorks: [],
  prep: [],
  heroIcon: '',
  durationLabel: '',
  areaLabel: '',
  guarantee: '',
  ctaCaption: '',
  ctaLabel: '',
  active: true,
  slugTouched: false,
  ownForm: false,
});

const categoryToDraft = (category: CatalogueCategory): CategoryDraft => ({
  id: category.id,
  name: category.name,
  slug: category.slug,
  description: category.description,
  imagePath: category.imagePath,
  parentId: category.parentId,
  displayOrder: String(category.displayOrder),
  active: category.active,
  slugTouched: true,
  startFrom: 'default',
});

const serviceToDraft = (service: CatalogueService): ServiceDraft => ({
  id: service.id,
  name: service.name,
  slug: service.slug,
  categoryId: service.categoryId,
  description: service.description,
  imagePath: service.imagePath,
  imageFocus: service.imageFocus ?? 'top',
  pricingType: service.pricingType,
  price: service.pricingType === 'quote' ? '' : String(service.price),
  durationMinutes: String(service.durationMinutes),
  itemsTitle: service.itemsTitle ?? '',
  items: service.items.map((item) => ({
    key: item.id,
    id: item.id,
    name: item.name,
    description: item.description,
    groupName: item.groupName ?? '',
    price: String(item.price),
    durationMinutes: String(item.durationMinutes),
    maxQuantity: String(item.maxQuantity),
    active: item.active,
  })),
  requiredSkillIds: service.requiredSkillIds,
  popularRank: service.popularRank === null ? '' : String(service.popularRank),
  tag: service.tag ?? '',
  includes: service.includes,
  excludes: service.excludes,
  highlights: service.highlights ?? [],
  howItWorks: [],
  prep: service.prep ?? [],
  heroIcon: service.heroIcon ?? '',
  durationLabel: service.durationLabel ?? '',
  areaLabel: service.areaLabel ?? '',
  guarantee: service.guarantee ?? '',
  ctaCaption: service.ctaCaption ?? '',
  ctaLabel: service.ctaLabel ?? '',
  active: service.active,
  slugTouched: true,
  ownForm: false,
});

/**
 * The schema a freshly created category or service should start from: the chosen
 * category's current form, else the global default. `undefined` retries with the default
 * when the chosen category has no form of its own.
 */
const formSourceSchema = (forms: FormCatalogue, startFrom: string): FormSchema | null =>
  (startFrom === 'default'
    ? null
    : currentDefinition(forms.definitions, { kind: 'category', id: startFrom }))?.schema ??
  defaultDefinition(forms.definitions)?.schema ??
  null;

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

let itemKeySeq = 0;
const newItemDraft = (): ItemDraft => ({
  key: `new-item-${Date.now()}-${itemKeySeq++}`,
  name: '',
  description: '',
  groupName: '',
  price: '',
  durationMinutes: '60',
  maxQuantity: '10',
  active: true,
});

/** Cheapest active item, or null when the service has no active item. */
const cheapestDraftItemPrice = (draft: ServiceDraft): number | null => {
  const prices = draft.items
    .filter((item) => item.active)
    .map((item) => Number(item.price))
    .filter((price) => Number.isFinite(price) && price >= 0);
  return prices.length > 0 ? Math.min(...prices) : null;
};

export function CataloguePage({
  notify,
  userId = null,
}: {
  notify: (message: string) => void;
  /** Recorded as the author of the form copy published for new items. */
  userId?: string | null;
}) {
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<'all' | 'active' | 'hidden'>('all');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [editor, setEditor] = useState<Editor>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [formError, setFormError] = useState('');
  const [pricingChangeWarning, setPricingChangeWarning] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setCatalogue(await loadCatalogue());
      setError(null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not read the catalogue.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const categories = catalogue?.categories ?? [];
  const services = catalogue?.services ?? [];

  const matches = useCallback(
    (item: { name: string; slug: string; description: string; active: boolean }) => {
      if (activeFilter === 'active' && !item.active) return false;
      if (activeFilter === 'hidden' && item.active) return false;
      const term = query.trim().toLowerCase();
      if (!term) return true;
      return `${item.name} ${item.slug} ${item.description}`.toLowerCase().includes(term);
    },
    [activeFilter, query],
  );

  const filteredCategories = useMemo(() => {
    const keep = new Set(categories.filter((category) => matches(category)).map((category) => category.id));
    // Keep the ancestors of a matching child so the tree does not lose its root.
    const byId = new Map(categories.map((category) => [category.id, category]));
    for (const id of [...keep]) {
      let parentId = byId.get(id)?.parentId ?? null;
      while (parentId && !keep.has(parentId)) {
        keep.add(parentId);
        parentId = byId.get(parentId)?.parentId ?? null;
      }
    }
    return categories.filter((category) => keep.has(category.id));
  }, [categories, matches]);

  const filteredServices = useMemo(
    () =>
      services.filter(
        (service) =>
          matches(service) && (selectedCategoryId === 'all' || service.categoryId === selectedCategoryId),
      ),
    [services, matches, selectedCategoryId],
  );

  const categoryName = (id: string): string =>
    categories.find((category) => category.id === id)?.name ?? 'Uncategorised';

  const serviceCount = (categoryId: string): number =>
    services.filter((service) => service.categoryId === categoryId).length;

  /** A category cannot be its own parent or sit under one of its own children. */
  const descendantIds = (id: string): Set<string> => {
    const found = new Set<string>();
    const walk = (parentId: string) => {
      for (const category of categories) {
        if (category.parentId === parentId && !found.has(category.id)) {
          found.add(category.id);
          walk(category.id);
        }
      }
    };
    walk(id);
    return found;
  };

  const toggleActive = async (kind: 'category' | 'service', id: string, active: boolean) => {
    const item = kind === 'category' ? categories.find((row) => row.id === id) : services.find((row) => row.id === id);
    try {
      if (kind === 'category') await setCategoryActive(id, active);
      else await setServiceActive(id, active);
      await refresh();
      notify(
        item
          ? `${item.name} ${active ? 'is live in the customer catalogue' : 'is hidden from customers'}.`
          : 'Catalogue updated.',
      );
    } catch (toggleError) {
      notify(toggleError instanceof Error ? `Update failed: ${toggleError.message}` : 'Update failed.');
    }
  };

  const uploadImage = async (file: File) => {
    if (!editor) return;
    const draft = editor.draft;
    setUploading(true);
    setFormError('');
    try {
      const path = await uploadCatalogueImage(
        file,
        editor.kind,
        draft.slug || slugify(draft.name) || 'image',
      );
      setEditor({ ...editor, draft: { ...draft, imagePath: path } } as Editor);
    } catch (uploadError) {
      setFormError(uploadError instanceof Error ? uploadError.message : 'The image could not be uploaded.');
    } finally {
      setUploading(false);
    }
  };

  /**
   * Publishes the new item's own version 1, copied from the chosen category's form (or the
   * global default). Failure here never undoes the save; the item exists and its form can
   * still be set up in Booking forms.
   */
  const copyForm = async (
    target: { kind: 'category' | 'service'; id: string },
    startFrom: string,
  ) => {
    try {
      const forms = await loadFormCatalogue();
      const schema = formSourceSchema(forms, startFrom);
      if (!schema) return;
      await publishForm(target, schema, userId);
    } catch {
      notify('Saved, but the booking form copy failed. Set it up under Booking forms.');
    }
  };

  const submit = async (confirmPricingChange = false) => {
    if (!editor) return;
    setFormError('');

    const name = editor.draft.name.trim();
    const slug = editor.draft.slug.trim();
    if (!name) return setFormError('Give this item a name.');
    if (!slugPattern.test(slug)) {
      return setFormError('The slug can only use lowercase letters, numbers and single dashes.');
    }

    // Past bookings keep the pricing mode and price they were booked with, so the
    // change only shifts how new bookings are priced. Warn before it lands.
    if (editor.kind === 'service' && editor.draft.id && !confirmPricingChange) {
      const original = services.find((service) => service.id === editor.draft.id);
      if (original && original.pricingType !== editor.draft.pricingType) {
        setPricingChangeWarning(
          `Pricing changes from ${pricingLabels[original.pricingType].toLowerCase()} to ${pricingLabels[
            editor.draft.pricingType
          ].toLowerCase()}. Past bookings keep their recorded price and mode; only new bookings use the new setting.`,
        );
        return;
      }
    }
    setPricingChangeWarning(null);

    setSaving(true);
    try {
      if (editor.kind === 'category') {
        const draft = editor.draft;
        const order = Number(draft.displayOrder);
        if (!Number.isInteger(order) || order < 0) {
          return setFormError('Display order must be a whole number, 0 or higher.');
        }
        const saved = await saveCategory({
          id: draft.id,
          name,
          slug,
          description: draft.description,
          imagePath: draft.imagePath,
          parentId: draft.parentId,
          displayOrder: order,
          active: draft.active,
        });
        // The database seeds new categories from their parent or the default; copying a
        // sibling's form is the one case the dialog has to do itself.
        if (!draft.id && draft.startFrom !== 'default' && draft.startFrom !== draft.parentId) {
          await copyForm({ kind: 'category', id: saved.id }, draft.startFrom);
        }
        notify(`${name} saved.${draft.active ? '' : ' It is hidden from customers.'}`);
      } else {
        const draft = editor.draft;
        const duration = Number(draft.durationMinutes);
        const cheapestItemPrice = draft.pricingType === 'fixed' ? cheapestDraftItemPrice(draft) : null;
        const price = cheapestItemPrice !== null ? cheapestItemPrice : Number(draft.price || 0);
        const rank = draft.popularRank.trim() ? Number(draft.popularRank) : null;
        if (!draft.categoryId) {
          return setFormError('Choose the category this service belongs to.');
        }
        if (!Number.isInteger(duration) || duration <= 0) {
          return setFormError('Duration must be a whole number of minutes.');
        }
        if (draft.pricingType === 'fixed') {
          const activeItems = draft.items.filter((item) => item.active);
          if (activeItems.length === 0) {
            return setFormError('A fixed item-priced service needs at least one active item.');
          }
          const names = activeItems.map((item) => item.name.trim());
          if (names.some((name) => !name)) {
            return setFormError('Give every active item a name.');
          }
          const keys = activeItems.map((item) =>
            `${item.groupName.trim().toLocaleLowerCase()}\u0000${item.name.trim().toLocaleLowerCase()}`,
          );
          if (new Set(keys).size !== keys.length) {
            return setFormError('Active item names must be unique within their group.');
          }
          for (let index = 0; index < draft.items.length; index += 1) {
            const item = draft.items[index];
            const label = item.name.trim() || `Item ${index + 1}`;
            if (!item.name.trim()) return setFormError(`${label}: give the item a name.`);
            const itemPrice = Number(item.price);
            if (!Number.isFinite(itemPrice) || itemPrice < 0) {
              return setFormError(`${label}: enter a price of 0 or more.`);
            }
            if (item.active && itemPrice <= 0) {
              return setFormError(`${label}: enter a price greater than 0.`);
            }
            const itemDuration = Number(item.durationMinutes);
            if (!Number.isInteger(itemDuration) || itemDuration <= 0) {
              return setFormError(`${label}: duration must be a whole number of minutes.`);
            }
            const itemMax = Number(item.maxQuantity);
            if (!Number.isInteger(itemMax) || itemMax <= 0) {
              return setFormError(`${label}: max quantity must be a whole number of 1 or more.`);
            }
          }
        }
        if (draft.pricingType !== 'quote' && (!Number.isFinite(price) || price <= 0)) {
          return setFormError('Enter the price customers will pay.');
        }
        if (rank !== null && (!Number.isInteger(rank) || rank < 1 || rank > 99)) {
          return setFormError('Popular rank must be a whole number between 1 and 99, or left empty.');
        }
        const clean = (list: string[]) => list.map((item) => item.trim()).filter(Boolean);
        const saved = await saveService({
          id: draft.id,
          categoryId: draft.categoryId,
          name,
          slug,
          description: draft.description,
          imagePath: draft.imagePath,
          imageFocus: draft.imageFocus,
          pricingType: draft.pricingType,
          price,
          durationMinutes: duration,
          itemsTitle: draft.itemsTitle,
          items:
            draft.pricingType === 'fixed'
              ? draft.items.map((item, index) => ({
                  id: item.id,
                  name: item.name.trim(),
                  description: item.description.trim() || null,
                  price: Number(item.price || 0),
                  durationMinutes: Number(item.durationMinutes),
                  maxQuantity: Number(item.maxQuantity),
                  displayOrder: index,
                  groupName: item.groupName.trim() || null,
                  active: item.active,
                }))
              : undefined,
          requiredSkillIds: draft.requiredSkillIds,
          popularRank: rank,
          tag: draft.tag,
          includes: clean(draft.includes),
          excludes: clean(draft.excludes),
          highlights: clean(draft.highlights),
          howItWorks: draft.howItWorks,
          prep: clean(draft.prep),
          heroIcon: draft.heroIcon,
          durationLabel: draft.durationLabel,
          areaLabel: draft.areaLabel,
          guarantee: draft.guarantee,
          ctaCaption: draft.ctaCaption,
          ctaLabel: draft.ctaLabel,
          active: draft.active,
        });
        if (!draft.id && draft.ownForm) {
          await copyForm({ kind: 'service', id: saved.id }, draft.categoryId);
        }
        notify(`${name} saved.${draft.active ? '' : ' It is hidden from customers.'}`);
      }
      setEditor(null);
      await refresh();
    } catch (saveError) {
      setFormError(saveError instanceof Error ? saveError.message : 'The item could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  const activeCategories = categories.filter((category) => category.active).length;
  const activeServices = services.filter((service) => service.active).length;
  const quoteServices = services.filter((service) => service.pricingType === 'quote').length;
  const missingImages = services.filter((service) => !service.imagePath).length;

  const openCategory = (category?: CatalogueCategory) => {
    setFormError('');
    setPricingChangeWarning(null);
    setEditor({
      kind: 'category',
      draft: category
        ? categoryToDraft(category)
        : blankCategoryDraft(categories.length ? Math.max(...categories.map((row) => row.displayOrder)) + 1 : 1),
    });
  };

  const openService = (service?: CatalogueService) => {
    setFormError('');
    setPricingChangeWarning(null);
    const defaultCategory =
      selectedCategoryId !== 'all' ? selectedCategoryId : (categories[0]?.id ?? '');
    setEditor({
      kind: 'service',
      draft: service ? serviceToDraft(service) : blankServiceDraft(defaultCategory),
    });
  };

  // Reordering only makes sense on the unfiltered tree; filtered rows are not siblings.
  const canReorder = query.trim() === '' && activeFilter === 'all';

  const moveCategory = async (draggedId: string, targetId: string) => {
    const dragged = categories.find((category) => category.id === draggedId);
    const target = categories.find((category) => category.id === targetId);
    if (!dragged || !target || dragged.id === target.id) return;
    if (dragged.parentId !== target.parentId) {
      notify('Drag within a level, or change the parent in the category editor.');
      return;
    }

    const siblings = categories.filter((category) => category.parentId === dragged.parentId);
    const from = siblings.findIndex((category) => category.id === dragged.id);
    const to = siblings.findIndex((category) => category.id === target.id);
    if (from < 0 || to < 0 || from === to) return;

    const ordered = [...siblings];
    ordered.splice(to, 0, ...ordered.splice(from, 1));
    const updates = ordered
      .map((category, index) => ({ category, displayOrder: (index + 1) * 10 }))
      .filter(({ category, displayOrder }) => category.displayOrder !== displayOrder)
      .map(({ category, displayOrder }) => ({ id: category.id, displayOrder }));
    if (updates.length === 0) return;

    try {
      await saveCategoryOrder(updates);
      await refresh();
      notify(`${dragged.name} moved.`);
    } catch (reorderError) {
      notify(reorderError instanceof Error ? `Reorder failed: ${reorderError.message}` : 'Reorder failed.');
    }
  };

  const renderCategoryRow = (category: CatalogueCategory, depth: number) => {
    const children = categories.filter((row) => row.parentId === category.id);
    const isOpen = expanded[category.id] ?? true;
    const isSelected = selectedCategoryId === category.id;
    return (
      <div key={category.id}>
        <div
          className={cx(
            'cat-row',
            isSelected && 'cat-row-active',
            dragId === category.id && 'cat-row-dragging',
            dragOverId === category.id && 'cat-row-over',
          )}
          style={{ paddingLeft: depth * 14 }}
          draggable={canReorder}
          onDragStart={(event) => {
            setDragId(category.id);
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', category.id);
          }}
          onDragOver={(event) => {
            if (!canReorder || !dragId || dragId === category.id) return;
            event.preventDefault();
            setDragOverId(category.id);
          }}
          onDragLeave={() =>
            setDragOverId((current) => (current === category.id ? null : current))
          }
          onDrop={(event) => {
            event.preventDefault();
            const id = dragId ?? event.dataTransfer.getData('text/plain');
            setDragId(null);
            setDragOverId(null);
            if (id) void moveCategory(id, category.id);
          }}
          onDragEnd={() => {
            setDragId(null);
            setDragOverId(null);
          }}
        >
          {canReorder ? (
            <span className="cat-grip" aria-hidden="true">
              ⋮⋮
            </span>
          ) : null}
          {children.length > 0 ? (
            <button
              type="button"
              className="cat-caret"
              aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${category.name}`}
              onClick={() => setExpanded((current) => ({ ...current, [category.id]: !isOpen }))}
            >
              <Icon name={isOpen ? 'chevronDown' : 'chevronRight'} size={13} />
            </button>
          ) : (
            <span className="cat-caret" />
          )}
          <button
            type="button"
            className="cat-select"
            onClick={() => setSelectedCategoryId(isSelected ? 'all' : category.id)}
          >
            <span>
              <strong>{category.name}</strong>
              <small>
                {category.slug} · {serviceCount(category.id)} service
                {serviceCount(category.id) === 1 ? '' : 's'}
              </small>
            </span>
            <StatusChip label={category.active ? 'Live' : 'Hidden'} tone={category.active ? 'success' : 'neutral'} />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label={`Edit ${category.name}`}
            onClick={() => openCategory(category)}
          >
            <Icon name="settings" size={15} />
          </button>
        </div>
        {children.length > 0 && isOpen
          ? children.map((child) => renderCategoryRow(child, depth + 1))
          : null}
      </div>
    );
  };

  const cheapestItem =
    editor?.kind === 'service' && editor.draft.pricingType === 'fixed'
      ? cheapestDraftItemPrice(editor.draft)
      : null;

  const updateItem = (index: number, changes: Partial<ItemDraft>) => {
    if (!editor || editor.kind !== 'service') return;
    const items = editor.draft.items.map((item, rowIndex) =>
      rowIndex === index ? { ...item, ...changes } : item,
    );
    setEditor({ ...editor, draft: { ...editor.draft, items } });
  };

  return (
    <div className="page catalogue-page">
      <PageHeader
        eyebrow="Catalogue"
        title="Service catalogue"
        subtitle="Categories and services the customer app books from. Hiding an item keeps its history intact."
        actions={
          <>
            <Button icon="refresh" disabled={loading} onClick={() => void refresh()}>
              {loading ? 'Refreshing…' : 'Reload'}
            </Button>
            <Button icon="plus" onClick={() => openCategory()}>
              Add category
            </Button>
            <Button variant="primary" icon="plus" onClick={() => openService()}>
              Add service
            </Button>
          </>
        }
      />

      <div className="kpis">
        <KpiCard
          label="Categories live"
          value={`${activeCategories}/${categories.length}`}
          detail="Hidden categories leave the catalogue"
          icon="services"
        />
        <KpiCard
          label="Services live"
          value={`${activeServices}/${services.length}`}
          detail="Bookable in the customer app"
          icon="bookings"
          tone="blue"
        />
        <KpiCard
          label="Quote-only services"
          value={String(quoteServices)}
          detail="Priced after inspection"
          icon="reports"
          tone="yellow"
        />
        <KpiCard
          label="Missing images"
          value={String(missingImages)}
          detail="Services still using the bundled art"
          icon="image"
          tone="rose"
        />
      </div>

      {error ? (
        <section className="card restricted" role="alert">
          <h2>Could not load the catalogue</h2>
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
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search categories and services"
            aria-label="Search the catalogue"
          />
        </label>
        <span className="select-field">
          <select
            value={activeFilter}
            onChange={(event) => setActiveFilter(event.target.value as typeof activeFilter)}
            aria-label="Filter by visibility"
          >
            <option value="all">All items</option>
            <option value="active">Live only</option>
            <option value="hidden">Hidden only</option>
          </select>
        </span>
        {selectedCategoryId !== 'all' ? (
          <Button className="clear-filters" onClick={() => setSelectedCategoryId('all')}>
            Clear category filter
          </Button>
        ) : null}
        <span className="filter-note">
          {filteredServices.length} service{filteredServices.length === 1 ? '' : 's'} shown
        </span>
      </div>

      <div className="forms-layout">
        <aside className="forms-rail">
          <SectionCard
            title="Categories"
            meta={
              canReorder
                ? 'Drag a row to reorder it within its level; parents group the tree'
                : 'Parent categories group the tree'
            }
            action={
              <Button className="btn-small" icon="plus" onClick={() => openCategory()}>
                Add
              </Button>
            }
          >
            <div className="stack-list">
              <button
                type="button"
                className={cx('cat-row', 'cat-row-all', selectedCategoryId === 'all' && 'cat-row-active')}
                onClick={() => setSelectedCategoryId('all')}
              >
                <span className="cat-caret" />
                <span className="cat-select">
                  <span>
                    <strong>All services</strong>
                    <small>{services.length} in the catalogue</small>
                  </span>
                </span>
              </button>
              {filteredCategories
                .filter((category) => !category.parentId || !categories.some((row) => row.id === category.parentId))
                .map((category) => renderCategoryRow(category, 0))}
              {filteredCategories.length === 0 && categories.length > 0 ? (
                <p className="field-note">
                  <Icon name="search" size={14} />
                  No categories match this filter.
                </p>
              ) : null}
            </div>
          </SectionCard>

          <div className="source-card">
            <span className="source-icon">
              <Icon name="alert" size={18} />
            </span>
            <div>
              <strong>Deactivate, do not delete</strong>
              <p>
                Hiding a service or category removes it from new bookings. Past bookings, quotes and
                form snapshots keep pointing at it.
              </p>
            </div>
          </div>
        </aside>

        <div className="forms-main">
          <SectionCard
            title={selectedCategoryId === 'all' ? 'All services' : categoryName(selectedCategoryId)}
            meta="Pricing mode decides whether the customer pays, sees an hourly rate or requests a quote"
            action={
              <Button className="btn-small" icon="plus" onClick={() => openService()}>
                Add service
              </Button>
            }
          >
            {loading && !catalogue ? (
              <p className="page-loading" role="status">
                Loading the catalogue…
              </p>
            ) : filteredServices.length === 0 ? (
              <EmptyState
                icon="services"
                title="No services here"
                detail={
                  query || activeFilter !== 'all' || selectedCategoryId !== 'all'
                    ? 'Change the filters or add a service to this category.'
                    : 'Add the first service so customers can book it.'
                }
                action={
                  <Button variant="primary" icon="plus" onClick={() => openService()}>
                    Add service
                  </Button>
                }
              />
            ) : (
              <div className="table-scroll" role="region" aria-label="Catalogue services" tabIndex={0}>
                <table className="table" aria-label="Catalogue services">
                  <thead>
                    <tr>
                      <th>Service</th>
                      <th>Category</th>
                      <th>Pricing</th>
                      <th>Duration</th>
                      <th>Skill</th>
                      <th>Live</th>
                      <th className="align-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredServices.map((service) => {
                      const url = catalogueImageUrl(service.imagePath);
                      return (
                        <tr key={service.id}>
                          <td>
                            <div className="cell-person">
                              {url ? (
                                <img className="catalogue-thumb" src={url} alt="" />
                              ) : (
                                <span className="catalogue-thumb catalogue-thumb-empty">
                                  <Icon name="image" size={15} />
                                </span>
                              )}
                              <span className="cell-main">
                                <strong>{service.name}</strong>
                                <span className="cell-sub">
                                  {service.slug}
                                  {service.tag ? ` · ${service.tag}` : ''}
                                </span>
                              </span>
                            </div>
                          </td>
                          <td>{categoryName(service.categoryId)}</td>
                          <td>
                            <span className="cell-main price-cell">
                              <strong>{priceLabel(service)}</strong>
                              <span className="cell-sub">{pricingLabels[service.pricingType]}</span>
                            </span>
                          </td>
                          <td className="nowrap">{service.durationMinutes} min</td>
                          <td>
                            {(service.requiredSkillIds ?? [])
                              .map((id) => catalogue?.skills.find((skill) => skill.id === id)?.name)
                              .filter(Boolean)
                              .join(', ') || 'Any'}
                          </td>
                          <td>
                            <Toggle
                              checked={service.active}
                              label={`${service.active ? 'Hide' : 'Show'} ${service.name}`}
                              onChange={(next) => void toggleActive('service', service.id, next)}
                            />
                          </td>
                          <td>
                            <div className="row-actions">
                              <Button className="btn-small" onClick={() => openService(service)}>
                                Edit
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
        </div>
      </div>

      <Modal
        open={editor !== null}
        wide
        className={editor?.kind === 'service' ? 'modal-xl' : undefined}
        title={
          editor?.kind === 'category'
            ? editor.draft.id
              ? 'Edit category'
              : 'New category'
            : editor?.kind === 'service'
              ? editor.draft.id
                ? 'Edit service'
                : 'New service'
              : ''
        }
        description={
          editor?.kind === 'category'
            ? 'The category groups services and owns their default booking form.'
            : 'What the customer app shows on the service card and detail page.'
        }
        onClose={() => setEditor(null)}
        footer={
          <>
            <Button onClick={() => setEditor(null)}>Cancel</Button>
            {pricingChangeWarning ? (
              <Button
                variant="primary"
                icon="check"
                disabled={saving || uploading}
                onClick={() => void submit(true)}
              >
                {saving ? 'Saving…' : 'Save anyway'}
              </Button>
            ) : (
              <Button variant="primary" icon="check" disabled={saving || uploading} onClick={() => void submit()}>
                {saving ? 'Saving…' : 'Save'}
              </Button>
            )}
          </>
        }
      >
        {editor?.kind === 'category' ? (
          <div className="form-grid">
            <Field label="Name" hint="Shown in the category chips and page title">
              <input
                className="text-input"
                value={editor.draft.name}
                onChange={(event) => {
                  const name = event.target.value;
                  setEditor({
                    ...editor,
                    draft: {
                      ...editor.draft,
                      name,
                      slug: editor.draft.slugTouched ? editor.draft.slug : slugify(name),
                    },
                  });
                }}
              />
            </Field>
            <Field label="Slug" hint="Used by the mobile app routes; changing it breaks saved links">
              <input
                className="text-input"
                value={editor.draft.slug}
                onChange={(event) =>
                  setEditor({
                    ...editor,
                    draft: { ...editor.draft, slug: event.target.value, slugTouched: true },
                  })
                }
              />
            </Field>
            <Field label="Parent category" hint="Leave empty for a top-level category">
              <span className="select-field">
                <select
                  value={editor.draft.parentId ?? ''}
                  onChange={(event) =>
                    setEditor({
                      ...editor,
                      draft: { ...editor.draft, parentId: event.target.value || null },
                    })
                  }
                >
                  <option value="">Top level</option>
                  {categories
                    .filter(
                      (category) =>
                        category.id !== editor.draft.id &&
                        !(editor.draft.id && descendantIds(editor.draft.id).has(category.id)),
                    )
                    .map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                </select>
              </span>
            </Field>
            {!editor.draft.id ? (
              <Field
                label="Start from"
                hint="The booking form this category begins with; new categories otherwise copy their parent or the default"
              >
                <span className="select-field">
                  <select
                    value={editor.draft.startFrom}
                    onChange={(event) =>
                      setEditor({ ...editor, draft: { ...editor.draft, startFrom: event.target.value } })
                    }
                  >
                    <option value="default">Default form</option>
                    {categories.map((category) => (
                      <option key={category.id} value={category.id}>
                        Copy {category.name}
                      </option>
                    ))}
                  </select>
                </span>
              </Field>
            ) : null}
            <Field label="Display order" hint="Lower numbers appear first">
              <input
                className="text-input"
                type="number"
                min="0"
                value={editor.draft.displayOrder}
                onChange={(event) =>
                  setEditor({ ...editor, draft: { ...editor.draft, displayOrder: event.target.value } })
                }
              />
            </Field>
            <Field label="Description" hint="Short line under the category name">
              <textarea
                className="textarea"
                rows={3}
                value={editor.draft.description}
                onChange={(event) =>
                  setEditor({ ...editor, draft: { ...editor.draft, description: event.target.value } })
                }
              />
            </Field>
            <Field label="Image" hint="JPEG, PNG, WebP or SVG up to 2 MB">
              <div className="image-field">
                {catalogueImageUrl(editor.draft.imagePath) ? (
                  <img
                    className="image-field-preview"
                    src={catalogueImageUrl(editor.draft.imagePath) ?? ''}
                    alt=""
                  />
                ) : (
                  <span className="image-field-preview image-field-empty">
                    <Icon name="image" size={20} />
                  </span>
                )}
                <div className="image-field-actions">
                  <input
                    ref={fileInput}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/svg+xml"
                    hidden
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) void uploadImage(file);
                      event.target.value = '';
                    }}
                  />
                  <Button
                    icon="image"
                    disabled={uploading}
                    onClick={() => fileInput.current?.click()}
                  >
                    {uploading ? 'Uploading…' : 'Upload image'}
                  </Button>
                  {editor.draft.imagePath ? (
                    <Button
                      variant="ghost"
                      onClick={() =>
                        setEditor({ ...editor, draft: { ...editor.draft, imagePath: null } })
                      }
                    >
                      Remove
                    </Button>
                  ) : null}
                </div>
              </div>
            </Field>
            <div className="inline-field">
              <span>Visible to customers</span>
              <Toggle
                checked={editor.draft.active}
                label="Category visible to customers"
                onChange={(next) => setEditor({ ...editor, draft: { ...editor.draft, active: next } })}
              />
            </div>
            {formError ? (
              <p className="form-error">
                <Icon name="alert" size={14} />
                {formError}
              </p>
            ) : null}
          </div>
        ) : null}

        {editor?.kind === 'service' ? (
          <div className="catalogue-editor">
          <div className="form-grid">
            <Field label="Name">
              <input
                className="text-input"
                value={editor.draft.name}
                onChange={(event) => {
                  const name = event.target.value;
                  setEditor({
                    ...editor,
                    draft: {
                      ...editor.draft,
                      name,
                      slug: editor.draft.slugTouched ? editor.draft.slug : slugify(name),
                    },
                  });
                }}
              />
            </Field>
            <Field label="Slug" hint="Client route and API key for this service">
              <input
                className="text-input"
                value={editor.draft.slug}
                onChange={(event) =>
                  setEditor({
                    ...editor,
                    draft: { ...editor.draft, slug: event.target.value, slugTouched: true },
                  })
                }
              />
            </Field>
            <Field label="Category" hint="Controls grouping and the inherited booking form">
              <span className="select-field">
                <select
                  value={editor.draft.categoryId}
                  onChange={(event) =>
                    setEditor({ ...editor, draft: { ...editor.draft, categoryId: event.target.value } })
                  }
                >
                  <option value="">Choose a category</option>
                  {categories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                      {category.active ? '' : ' (hidden)'}
                    </option>
                  ))}
                </select>
              </span>
            </Field>
            <Field
              label="Required skills"
              hint="Dispatch only offers technicians who hold every skill ticked here">
              {(catalogue?.skills ?? []).length === 0 ? (
                <p className="field-note">No skills exist yet. Add them in the skills list first.</p>
              ) : (
                <div className="skill-picker">
                  {(catalogue?.skills ?? []).map((skill) => {
                    const checked = editor.draft.requiredSkillIds.includes(skill.id);
                    return (
                      <label className="skill-picker-option" key={skill.id}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setEditor({
                              ...editor,
                              draft: {
                                ...editor.draft,
                                requiredSkillIds: checked
                                  ? editor.draft.requiredSkillIds.filter((id) => id !== skill.id)
                                  : [...editor.draft.requiredSkillIds, skill.id],
                              },
                            })
                          }
                        />
                        <span className="skill-picker-name">{skill.name}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </Field>
            <Field label="Pricing mode" hint="Hourly services are quoted from hours; quote-only services price after inspection">
              <div className="segmented">
                {(Object.keys(pricingLabels) as PricingType[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    className={cx('segmented-btn', editor.draft.pricingType === mode && 'segmented-btn-on')}
                    onClick={() =>
                      setEditor({ ...editor, draft: { ...editor.draft, pricingType: mode } })
                    }
                  >
                    {pricingLabels[mode]}
                  </button>
                ))}
              </div>
            </Field>
            <Field
              label={editor.draft.pricingType === 'hourly' ? 'Hourly rate (UGX)' : 'Price (UGX)'}
              hint={
                editor.draft.pricingType === 'quote'
                  ? 'Quote services carry no price'
                  : editor.draft.pricingType === 'fixed' && cheapestItem !== null
                    ? 'Set by the cheapest active item below'
                    : undefined
              }
            >
              <input
                className="text-input"
                type="number"
                min="0"
                step="500"
                disabled={
                  editor.draft.pricingType === 'quote' ||
                  (editor.draft.pricingType === 'fixed' && cheapestItem !== null)
                }
                value={
                  editor.draft.pricingType === 'quote'
                    ? ''
                    : editor.draft.pricingType === 'fixed' && cheapestItem !== null
                      ? String(cheapestItem)
                      : editor.draft.price
                }
                onChange={(event) =>
                  setEditor({ ...editor, draft: { ...editor.draft, price: event.target.value } })
                }
              />
            </Field>
            <Field label="Duration (minutes)" hint="Default job length used for scheduling and slots">
              <input
                className="text-input"
                type="number"
                min="15"
                step="15"
                value={editor.draft.durationMinutes}
                onChange={(event) =>
                  setEditor({ ...editor, draft: { ...editor.draft, durationMinutes: event.target.value } })
                }
              />
            </Field>
            {editor.draft.pricingType === 'fixed' ? (
              <Field
                label="Items"
                hint="Size-based fixed pricing: customers pick items and quantities. Each item has its own price, duration and maximum quantity. Items are deactivated, never deleted."
              >
                <div>
                  <label className="form-field">
                    <span>Items step title</span>
                    <input
                      className="text-input"
                      value={editor.draft.itemsTitle}
                      placeholder="e.g. Choose your mattress size"
                      onChange={(event) =>
                        setEditor({
                          ...editor,
                          draft: { ...editor.draft, itemsTitle: event.target.value },
                        })
                      }
                    />
                  </label>
                  {editor.draft.items.length === 0 ? (
                    <p className="field-note">
                      No items yet. The service keeps its single fixed price until you add an active item.
                    </p>
                  ) : null}
                  {editor.draft.items.map((item, index) => (
                    <div
                      key={item.key}
                      style={{
                        border: '1px solid #DDE5DF',
                        borderRadius: 12,
                        padding: 12,
                        marginTop: 10,
                        opacity: item.active ? 1 : 0.6,
                      }}>
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 8,
                          marginBottom: 8,
                          flexWrap: 'wrap',
                        }}>
                        <strong>{item.name.trim() || `Item ${index + 1}`}</strong>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <Button
                            type="button"
                            variant="ghost"
                            disabled={index === 0}
                            onClick={() => {
                              const items = [...editor.draft.items];
                              [items[index - 1], items[index]] = [items[index], items[index - 1]];
                              setEditor({ ...editor, draft: { ...editor.draft, items } });
                            }}>
                            Up
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            disabled={index === editor.draft.items.length - 1}
                            onClick={() => {
                              const items = [...editor.draft.items];
                              [items[index], items[index + 1]] = [items[index + 1], items[index]];
                              setEditor({ ...editor, draft: { ...editor.draft, items } });
                            }}>
                            Down
                          </Button>
                          <Button
                            type="button"
                            variant={item.active ? 'ghost' : 'secondary'}
                            onClick={() => {
                              if (
                                item.active &&
                                item.id &&
                                !window.confirm(
                                  `Deactivate ${item.name.trim() || 'this item'}? Past bookings keep their saved names and prices. Items are never deleted.`,
                                )
                              ) {
                                return;
                              }
                              updateItem(index, { active: !item.active });
                            }}>
                            {item.active ? 'Deactivate' : 'Activate'}
                          </Button>
                          {item.id ? null : (
                            <Button
                              type="button"
                              variant="ghost"
                              onClick={() => {
                                const items = editor.draft.items.filter(
                                  (_, rowIndex) => rowIndex !== index,
                                );
                                setEditor({ ...editor, draft: { ...editor.draft, items } });
                              }}>
                              Remove
                            </Button>
                          )}
                        </div>
                      </div>
                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
                          gap: 8,
                        }}>
                        <label className="form-field">
                          <span>Name</span>
                          <input
                            className="text-input"
                            value={item.name}
                            placeholder="e.g. Single"
                            onChange={(event) => updateItem(index, { name: event.target.value })}
                          />
                        </label>
                        <label className="form-field">
                          <span>Group / tab (optional)</span>
                          <input
                            className="text-input"
                            value={item.groupName}
                            placeholder="e.g. Men's Wear"
                            onChange={(event) => updateItem(index, { groupName: event.target.value })}
                          />
                        </label>
                        <label className="form-field">
                          <span>Price (UGX)</span>
                          <input
                            className="text-input"
                            type="number"
                            min="0"
                            step="500"
                            value={item.price}
                            onChange={(event) => updateItem(index, { price: event.target.value })}
                          />
                        </label>
                        <label className="form-field">
                          <span>Duration (minutes)</span>
                          <input
                            className="text-input"
                            type="number"
                            min="15"
                            step="15"
                            value={item.durationMinutes}
                            onChange={(event) =>
                              updateItem(index, { durationMinutes: event.target.value })
                            }
                          />
                        </label>
                        <label className="form-field">
                          <span>Max quantity</span>
                          <input
                            className="text-input"
                            type="number"
                            min="1"
                            step="1"
                            value={item.maxQuantity}
                            onChange={(event) =>
                              updateItem(index, { maxQuantity: event.target.value })
                            }
                          />
                        </label>
                      </div>
                      <label className="form-field">
                        <span>Description (optional)</span>
                        <input
                          className="text-input"
                          value={item.description}
                          onChange={(event) =>
                            updateItem(index, { description: event.target.value })
                          }
                        />
                      </label>
                    </div>
                  ))}
                  <div style={{ marginTop: 10 }}>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() =>
                        setEditor({
                          ...editor,
                          draft: {
                            ...editor.draft,
                            items: [...editor.draft.items, newItemDraft()],
                          },
                        })
                      }>
                      Add item
                    </Button>
                  </div>
                </div>
              </Field>
            ) : null}
            <Field label="Popular rank" hint="1–6 puts the service in the Home popular row; empty keeps it out">
              <input
                className="text-input"
                type="number"
                min="1"
                max="99"
                value={editor.draft.popularRank}
                onChange={(event) =>
                  setEditor({ ...editor, draft: { ...editor.draft, popularRank: event.target.value } })
                }
              />
            </Field>
            <Field label="Tag" hint="Optional badge, e.g. Popular or New">
              <input
                className="text-input"
                value={editor.draft.tag}
                onChange={(event) =>
                  setEditor({ ...editor, draft: { ...editor.draft, tag: event.target.value } })
                }
              />
            </Field>
            <Field label="Description" hint="One line shown on the service card">
              <textarea
                className="textarea"
                rows={3}
                value={editor.draft.description}
                onChange={(event) =>
                  setEditor({ ...editor, draft: { ...editor.draft, description: event.target.value } })
                }
              />
            </Field>
            <Field label="What's included"
  hint="One item per line. Shown with ✓ on the customer service page"
>
  <BulletListEditor
    label="What's included"
    glyph="check"
    value={editor.draft.includes}
    onChange={(includes) => setEditor({ ...editor, draft: { ...editor.draft, includes } })}
  />
</Field>
<Field label="Not included" hint="One item per line; shown with ✕ on the customer service page">
  <BulletListEditor
    label="Not included"
    glyph="cross"
    value={editor.draft.excludes}
    onChange={(excludes) => setEditor({ ...editor, draft: { ...editor.draft, excludes } })}
  />
</Field>
<Field label="Good to know" hint="One item per line; shown with ℹ on the customer service page">
  <BulletListEditor
    label="Good to know"
    glyph="info"
    value={editor.draft.highlights}
    onChange={(highlights) => setEditor({ ...editor, draft: { ...editor.draft, highlights } })}
  />
</Field>
<Field label="Before we arrive" hint="One item per line; shown with ☐ on the customer service page">
  <BulletListEditor
    label="Before you arrive"
    glyph="box"
    value={editor.draft.prep}
    onChange={(prep) => setEditor({ ...editor, draft: { ...editor.draft, prep } })}
  />
</Field>
<Field label="Hero icon" hint="Optional icon tile above the title on the service page">
  <span className="select-field">
    <select
      value={editor.draft.heroIcon}
      onChange={(event) =>
        setEditor({ ...editor, draft: { ...editor.draft, heroIcon: event.target.value } })
      }
    >
      <option value="">No icon</option>
      {EXTRA_ICON_NAMES.map((name) => (
        <option key={name} value={name}>
          {name}
        </option>
      ))}
    </select>
  </span>
</Field>
<Field label="Typical duration" hint="Chip under the sections, e.g. 2–3 hours">
  <input
    className="text-input"
    value={editor.draft.durationLabel}
    onChange={(event) =>
      setEditor({ ...editor, draft: { ...editor.draft, durationLabel: event.target.value } })
    }
  />
</Field>
<Field label="Service area" hint="Chip next to the duration, e.g. Kampala">
  <input
    className="text-input"
    value={editor.draft.areaLabel}
    onChange={(event) =>
      setEditor({ ...editor, draft: { ...editor.draft, areaLabel: event.target.value } })
    }
  />
</Field>
<Field label="Guarantee line" hint="Short banner above the footer, e.g. Free re-clean within 24 hours">
  <input
    className="text-input"
    value={editor.draft.guarantee}
    onChange={(event) =>
      setEditor({ ...editor, draft: { ...editor.draft, guarantee: event.target.value } })
    }
  />
</Field>
<Field label="Footer caption" hint="Left side of the footer; empty derives it from the pricing mode">
  <input
    className="text-input"
    value={editor.draft.ctaCaption}
    onChange={(event) =>
      setEditor({ ...editor, draft: { ...editor.draft, ctaCaption: event.target.value } })
    }
  />
</Field>
<Field label="Button label" hint="Defaults to Book now">
  <input
    className="text-input"
    value={editor.draft.ctaLabel}
    onChange={(event) =>
      setEditor({ ...editor, draft: { ...editor.draft, ctaLabel: event.target.value } })
    }
  />
</Field>
            <Field label="Image" hint="JPEG, PNG, WebP or SVG up to 2 MB">
              <div className="image-field">
                {catalogueImageUrl(editor.draft.imagePath) ? (
                  <img
                    className="image-field-preview"
                    src={catalogueImageUrl(editor.draft.imagePath) ?? ''}
                    alt=""
                  />
                ) : (
                  <span className="image-field-preview image-field-empty">
                    <Icon name="image" size={20} />
                  </span>
                )}
                <div className="image-field-actions">
                  <input
                    ref={fileInput}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/svg+xml"
                    hidden
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) void uploadImage(file);
                      event.target.value = '';
                    }}
                  />
                  <Button
                    icon="image"
                    disabled={uploading}
                    onClick={() => fileInput.current?.click()}
                  >
                    {uploading ? 'Uploading…' : 'Upload image'}
                  </Button>
                  {editor.draft.imagePath ? (
                    <Button
                      variant="ghost"
                      onClick={() =>
                        setEditor({ ...editor, draft: { ...editor.draft, imagePath: null } })
                      }
                    >
                      Remove
                    </Button>
                  ) : null}
                </div>
              </div>
            </Field>
            <Field
              label="Image focus"
              hint="Which part of the photo the service card keeps in view when it crops the photo. The card is a wide, short shape."
            >
              <span className="select-field">
                <select
                  value={editor.draft.imageFocus}
                  onChange={(event) =>
                    setEditor({
                      ...editor,
                      draft: {
                        ...editor.draft,
                        imageFocus: event.target.value as ServiceImageFocus,
                      },
                    })
                  }
                >
                  <option value="top">Top of the photo</option>
                  <option value="center">Center of the photo</option>
                  <option value="bottom">Bottom of the photo</option>
                </select>
              </span>
            </Field>
            {!editor.draft.id ? (
              <div className="inline-field">
                <span>
                  Give this service its own booking form
                  <small className="field-hint">
                    Copies its category's form so you can customise it in Booking forms.
                  </small>
                </span>
                <Toggle
                  checked={editor.draft.ownForm}
                  label="Give this service its own booking form"
                  onChange={(next) => setEditor({ ...editor, draft: { ...editor.draft, ownForm: next } })}
                />
              </div>
            ) : null}
            <div className="inline-field">
              <span>Visible to customers</span>
              <Toggle
                checked={editor.draft.active}
                label="Service visible to customers"
                onChange={(next) => setEditor({ ...editor, draft: { ...editor.draft, active: next } })}
              />
            </div>
            {pricingChangeWarning ? (
              <p className="form-warning">
                <Icon name="alert" size={14} />
                {pricingChangeWarning}
              </p>
            ) : null}
            {formError ? (
              <p className="form-error">
                <Icon name="alert" size={14} />
                {formError}
              </p>
            ) : null}
          </div>
          <ServicePreview
            draft={editor.draft}
            imageUrl={catalogueImageUrl(editor.draft.imagePath)}
            imageFocus={editor.draft.imageFocus}
          />
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
