import {
  fieldsOf,
  type BookingConfig,
  type FieldOption,
  type FormField,
  type FormSchema,
  type FormSection,
} from '@mobile/lib/form-schema';
import { nextId } from './form-fields';
import { supabase } from './supabase';

/**
 * Booking form definitions (Workstream D).
 *
 * A category owns the default form for its services, a service may own an override, and
 * one global default covers everything else. Every save writes a new version row and flips
 * `is_current`, so existing bookings keep pointing at the definition they were answered
 * against via `booking_form_snapshots`.
 */

export type FormOwnerKind = 'default' | 'category' | 'service';

/** Id carried by the single global default owner; it has no database row of its own. */
export const DEFAULT_OWNER_ID = 'default';

export type FormOwner = {
  kind: FormOwnerKind;
  id: string;
  name: string;
  slug: string;
  active: boolean;
  categoryId?: string;
  categoryName?: string;
  /** Title of the priced item step, e.g. "Choose the rooms to deep clean". */
  itemsTitle?: string | null;
};

export type PreviewServiceItem = {
  id: string;
  name: string;
  description: string;
  price: number;
  durationMinutes: number;
  maxQuantity: number;
  /** Tab name for grouped items, e.g. Men's Wear for laundry. */
  group?: string | null;
};

/** Live service options as editable item options for a `priced_item_selector` field. */
export const serviceItemsAsOptions = (items: readonly PreviewServiceItem[]): FieldOption[] =>
  items.map((item) => ({
    id: item.id,
    label: item.name,
    description: item.description,
    price: item.price,
    minutes: item.durationMinutes,
    maxQuantity: item.maxQuantity,
  }));

/**
 * Updates each `priced_item_selector` field's own option list from the live catalogue,
 * keeping that selector's ids, order and extra editor-only items. It never seeds an
 * empty selector (explicit []) with every live item, and leaves legacy selectors with
 * undefined options untouched so they keep offering all items at runtime.
 */
export const withServiceItems = (
  schema: FormSchema,
  items: readonly PreviewServiceItem[],
): FormSchema => {
  if (items.length === 0) return schema;
  const byId = new Map(items.map((item) => [item.id, item]));
  return {
    ...schema,
    sections: schema.sections.map((section) => ({
      ...section,
      fields: section.fields.map((field) => {
        if (field.type !== 'priced_item_selector') return field;
        // Legacy selector: undefined means "offer all live items" in the customer app.
        if (!Array.isArray(field.options)) return field;
        return {
          ...field,
          options: field.options.map((option) => {
            const live = byId.get(option.id);
            if (!live) return { ...option };
            return {
              ...option,
              label: live.name,
              description: live.description,
              price: live.price,
              minutes: live.durationMinutes,
              maxQuantity: live.maxQuantity,
            };
          }),
        };
      }),
    })),
  };
};

/** Deterministic UUID-like id for a cloned priced item option (version 4 shape). */
const derivedOptionId = (seed: string): string => {
  const hash32 = (value: string, salt: number): string => {
    let hash = (0x811c9dc5 ^ salt) >>> 0;
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    hash ^= hash >>> 16;
    hash = Math.imul(hash, 0x85ebca6b) >>> 0;
    hash ^= hash >>> 13;
    hash = Math.imul(hash, 0xc2b2ae35) >>> 0;
    hash ^= hash >>> 16;
    return (hash >>> 0).toString(16).padStart(8, '0');
  };
  const hex = [0, 1, 2, 3].map((index) => hash32(seed, Math.imul(index + 1, 0x9e3779b9))).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};

/**
 * Repairs legacy forms where two priced item selectors shared the same option ids.
 * The first selector keeps its ids; later selectors get deterministic fresh ids so their
 * values become independent without changing on every render.
 */
export const normalizePricedItemOptions = (schema: FormSchema): FormSchema => {
  const seen = new Set<string>();
  let changedAny = false;
  const sections = schema.sections.map((section) => {
    let sectionChanged = false;
    const fields = section.fields.map((field) => {
      if (field.type !== 'priced_item_selector' || !Array.isArray(field.options)) return field;
      const remap = new Map<string, string>();
      let changed = false;
      const options = field.options.map((option, index) => {
        if (!seen.has(option.id)) {
          seen.add(option.id);
          return option;
        }
        changed = true;
        let nextId = derivedOptionId(`${schema.id}:${field.id}:${index}:${option.id}`);
        let suffix = 0;
        while (seen.has(nextId)) {
          suffix += 1;
          nextId = derivedOptionId(`${schema.id}:${field.id}:${index}:${option.id}:${suffix}`);
        }
        seen.add(nextId);
        if (!remap.has(option.id)) remap.set(option.id, nextId);
        return { ...option, id: nextId };
      });
      if (!changed) return field;
      sectionChanged = true;
      changedAny = true;
      return {
        ...field,
        options: options.map((option) =>
          option.requires?.length
            ? { ...option, requires: option.requires.map((id) => remap.get(id) ?? id) }
            : option,
        ),
      };
    });
    return sectionChanged ? { ...section, fields } : section;
  });
  return changedAny ? { ...schema, sections } : schema;
};

/** Fresh UUID for a duplicated priced item option, avoiding ids already in use. */
export const freshPricedOptionId = (taken: ReadonlySet<string>): string => {
  let id = '';
  do {
    try {
      id = crypto.randomUUID();
    } catch {
      // Deterministic fallback if randomUUID is unavailable; retries on collision.
      id = derivedOptionId(`${Date.now()}:${Math.random()}:${taken.size}`);
    }
  } while (taken.has(id));
  return id;
};

export type FormDefinitionRow = {
  id: string;
  serviceId: string | null;
  categoryId: string | null;
  isDefault: boolean;
  version: number;
  schema: FormSchema;
  isCurrent: boolean;
  createdAt: string;
  createdBy: string | null;
};

export type FormCatalogue = {
  /** `null` until a global default has been published. */
  defaultOwner: FormOwner | null;
  categories: FormOwner[];
  services: FormOwner[];
  definitions: FormDefinitionRow[];
};

/** The owner select needs a row for the global default even before one exists. */
const defaultOwner = (): FormOwner => ({
  kind: 'default',
  id: DEFAULT_OWNER_ID,
  name: 'All services (default)',
  slug: DEFAULT_OWNER_ID,
  active: true,
});

const mapDefinition = (row: {
  id: string;
  service_id: string | null;
  category_id: string | null;
  is_default?: boolean | null;
  version: number;
  schema: unknown;
  is_current: boolean;
  created_at: string;
  created_by: string | null;
}): FormDefinitionRow => ({
  id: row.id,
  serviceId: row.service_id,
  categoryId: row.category_id,
  isDefault: row.is_default ?? false,
  version: row.version,
  schema: row.schema as FormSchema,
  isCurrent: row.is_current,
  createdAt: row.created_at,
  createdBy: row.created_by,
});

export async function loadFormCatalogue(): Promise<FormCatalogue> {
  const [categoriesRes, servicesRes, definitionsRes] = await Promise.all([
    supabase
      .from('categories')
      .select('id, slug, name, parent_id, display_order, active')
      .order('display_order'),
    supabase.from('services').select('id, slug, name, category_id, items_title, active').order('name'),
    supabase
      .from('service_form_definitions')
      .select('id, service_id, category_id, is_default, version, schema, is_current, created_at, created_by')
      .order('version', { ascending: false }),
  ]);

  const failure = categoriesRes.error ?? servicesRes.error ?? definitionsRes.error;
  if (failure) throw new Error(failure.message);

  const categoryRows = categoriesRes.data ?? [];
  const categoryById = new Map(categoryRows.map((row) => [row.id, row]));

  const categories: FormOwner[] = categoryRows.map((row) => ({
    kind: 'category',
    id: row.id,
    name: row.name,
    slug: row.slug,
    active: row.active,
  }));

  const services: FormOwner[] = (servicesRes.data ?? []).map((row) => ({
    kind: 'service',
    id: row.id,
    name: row.name,
    slug: row.slug ?? row.id,
    active: row.active,
    categoryId: row.category_id,
    categoryName: categoryById.get(row.category_id)?.name ?? 'Uncategorised',
    itemsTitle: row.items_title ?? null,
  }));

  const definitions = (definitionsRes.data ?? []).map(mapDefinition);

  return {
    defaultOwner: defaultOwner(),
    categories,
    services,
    definitions,
  };
}

/** Active priced items for a service, for the form preview. */
export async function loadServiceItems(serviceId: string): Promise<PreviewServiceItem[]> {
  const { data, error } = await supabase
    .from('service_options')
    .select('id, name, description, price, duration_minutes, max_quantity, group_name')
    .eq('service_id', serviceId)
    .eq('active', true)
    .order('display_order')
    .order('name');
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description ?? '',
    price: typeof row.price === 'string' ? Number(row.price) : (row.price ?? 0),
    durationMinutes: row.duration_minutes,
    maxQuantity: row.max_quantity,
    group: row.group_name ?? null,
  }));
}

/** Matches a definition row to the owner it belongs to. */
const ownsRow = (row: FormDefinitionRow, owner: Pick<FormOwner, 'kind' | 'id'>): boolean => {
  if (owner.kind === 'default') return row.isDefault;
  if (owner.kind === 'category') return row.categoryId === owner.id;
  return row.serviceId === owner.id;
};

/** The current definition owned by the global default, a category or a service, if any. */
export const currentDefinition = (
  definitions: readonly FormDefinitionRow[],
  owner: Pick<FormOwner, 'kind' | 'id'>,
): FormDefinitionRow | null =>
  definitions.find((row) => row.isCurrent && ownsRow(row, owner)) ?? null;

/** The global default definition the API falls back to. */
export const defaultDefinition = (
  definitions: readonly FormDefinitionRow[],
): FormDefinitionRow | null => currentDefinition(definitions, { kind: 'default', id: DEFAULT_OWNER_ID });

/**
 * What the client would receive for a service: its own form, else its category's, else the
 * global default. Mirrors `effectiveFormDefinition` in the backend API.
 */
export const effectiveDefinition = (
  definitions: readonly FormDefinitionRow[],
  service: FormOwner,
): FormDefinitionRow | null =>
  currentDefinition(definitions, { kind: 'service', id: service.id }) ??
  (service.categoryId
    ? currentDefinition(definitions, { kind: 'category', id: service.categoryId })
    : null) ??
  defaultDefinition(definitions);

/** Newest first, current row included. */
export const versionsFor = (
  definitions: readonly FormDefinitionRow[],
  owner: Pick<FormOwner, 'kind' | 'id'>,
): FormDefinitionRow[] => definitions.filter((row) => ownsRow(row, owner)).sort((a, b) => b.version - a.version);

/** Fields in the schema whose `showIf` points at this field id. */
export const dependentsOf = (schema: FormSchema, fieldId: string): FormField[] =>
  fieldsOf(schema).filter((field) => field.showIf?.fieldId === fieldId);

/**
 * Copies a step with fresh section and field ids. Condition rules that pointed inside
 * the copied step follow the copy; rules against earlier fields keep pointing at them.
 */
export function cloneSection(
  section: FormSection,
  taken: ReadonlySet<string>,
  title?: string,
): FormSection {
  const used = new Set(taken);
  const idMap = new Map<string, string>();
  const sectionId = nextId(used, section.id);
  used.add(sectionId);

  const usedOptionIds = new Set(
    section.fields.flatMap((field) => (field.options ?? []).map((option) => option.id)),
  );
  const copied: FormField[] = section.fields.map((field) => {
    const fieldId = nextId(used, field.type.replace('-', '_'));
    used.add(fieldId);
    idMap.set(field.id, fieldId);
    if (field.type !== 'priced_item_selector') {
      // Other option ids only need to be unique inside their field, which is new.
      return { ...field, id: fieldId, options: field.options?.map((option) => ({ ...option })) };
    }
    const optionIdMap = new Map<string, string>();
    const options = field.options?.map((option) => {
      const nextOptionId = freshPricedOptionId(usedOptionIds);
      usedOptionIds.add(nextOptionId);
      optionIdMap.set(option.id, nextOptionId);
      return { ...option, id: nextOptionId };
    });
    return {
      ...field,
      id: fieldId,
      options: options?.map((option) =>
        option.requires?.length
          ? { ...option, requires: option.requires.map((id) => optionIdMap.get(id) ?? id) }
          : option,
      ),
    };
  });

  return {
    ...section,
    id: sectionId,
    title: title ?? `${section.title || 'Step'} copy`,
    fields: copied.map((field) => ({
      ...field,
      showIf: field.showIf
        ? { ...field.showIf, fieldId: idMap.get(field.showIf.fieldId) ?? field.showIf.fieldId }
        : undefined,
    })),
  };
}

/** Starter steps offered when adding a step, so a new step is valid immediately. */
export const STEP_TEMPLATES: {
  id: string;
  label: string;
  build: (taken: ReadonlySet<string>) => FormSection;
}[] = [
  {
    id: 'blank',
    label: 'Blank step',
    build: (taken) => ({
      id: nextId(taken, 'step'),
      title: 'New step',
      fields: [
        { id: nextId(taken, 'text'), type: 'text', label: 'New question', required: false },
      ],
    }),
  },
  {
    id: 'size',
    label: 'Size & rooms',
    build: (taken) => {
      const used = new Set(taken);
      const field = (id: string) => {
        const next = nextId(used, id);
        used.add(next);
        return next;
      };
      return {
        id: nextId(used, 'size'),
        title: 'Size & rooms',
        fields: [
          { id: field('bedrooms'), type: 'counter', label: 'Bedrooms', required: true, min: 0, max: 10, minutesPerUnit: 20 },
          { id: field('bathrooms'), type: 'counter', label: 'Bathrooms', required: true, min: 0, max: 10, minutesPerUnit: 25 },
          {
            id: field('home_size'),
            type: 'select',
            label: 'Home size',
            required: true,
            options: [
              { id: 'small', label: 'Small', minutes: 30 },
              { id: 'medium', label: 'Medium', minutes: 60 },
              { id: 'large', label: 'Large', minutes: 120 },
            ],
          },
        ],
      };
    },
  },
  {
    id: 'condition',
    label: 'Condition',
    build: (taken) => {
      const used = new Set(taken);
      return {
        id: nextId(used, 'condition'),
        title: 'Condition',
        fields: [
          {
            id: nextId(used, 'condition'),
            type: 'select',
            label: 'How is the place?',
            required: true,
            options: [
              { id: 'light', label: 'Light tidy', minutes: 0 },
              { id: 'standard', label: 'Standard', minutes: 30 },
              { id: 'heavy', label: 'Needs a deep clean', minutes: 120, flagsQuote: true },
            ],
          },
        ],
      };
    },
  },
  {
    id: 'access',
    label: 'Access & notes',
    build: (taken) => {
      const used = new Set(taken);
      const notes = nextId(used, 'access_notes');
      used.add(notes);
      return {
        id: nextId(used, 'access'),
        title: 'Access & notes',
        fields: [
          { id: notes, type: 'textarea', label: 'Access notes', helper: 'Gate codes, parking, pets', required: false },
          {
            id: nextId(used, 'parking'),
            type: 'boolean',
            label: 'Parking available?',
            required: false,
            showIf: { fieldId: notes, op: 'truthy' },
          },
        ],
      };
    },
  },
  {
    id: 'photos',
    label: 'Photos',
    build: (taken) => ({
      id: nextId(taken, 'photos'),
      title: 'Photos',
      fields: [
        { id: nextId(taken, 'media'), type: 'media-slot', label: 'Photos', required: false, maxMedia: 5 },
      ],
    }),
  },
];

export const blankSchema = (owner: FormOwner): FormSchema => ({
  id: owner.slug,
  version: 1,
  heading: 'Tell us about the job',
  sections: [{ id: 'details', title: 'Job details', fields: [{ id: 'job_details', type: 'text', label: 'Tell us about the job', required: false }] }],
  mediaRequired: false,
  mediaHint: 'Photos help us quote accurately.',
});

/** One editable page in the unified workspace. */
export type PageRef =
  | { stage: 'details'; page: 'pricing' | 'extras' }
  | { stage: 'scope'; stepId: string };

/** The order a customer walks through the editable pages. */
export const orderedPages = (draft: FormSchema): PageRef[] => [
  { stage: 'details', page: 'pricing' },
  ...(draft.booking?.extras?.enabled === false
    ? []
    : [{ stage: 'details', page: 'extras' } as PageRef]),
  ...draft.sections.map((section): PageRef => ({ stage: 'scope', stepId: section.id })),
];

export const samePage = (a: PageRef, b: PageRef): boolean =>
  a.stage === b.stage &&
  (a.stage === 'details'
    ? a.page === (b as typeof a).page
    : a.stepId === (b as typeof a).stepId);

export type BookingPageError = { page: 'pricing' | 'extras'; message: string };

/**
 * Validation for Stage 1 (details + extras) booking config, tagged with the page
 * that owns the problem so the rail can place the error dot.
 */
export function validateBooking(schema: FormSchema): BookingPageError[] {
  const errors: BookingPageError[] = [];
  const d = schema.booking?.details;
  const x = schema.booking?.extras;

  if (d?.showFrequency !== false) {
    const enabled = (d?.frequencyOptions ?? []).filter((o) => o.enabled === false).length;
    if (enabled >= 3) {
      errors.push({
        page: 'pricing',
        message: 'Offer at least one frequency, or hide the frequency section.',
      });
    }
  }

  const seen = new Set<string>();
  for (const [index, item] of (x?.items ?? []).entries()) {
    const where = `Extra ${index + 1}`;
    if (!item.id) errors.push({ page: 'extras', message: `${where} has no id.` });
    if (seen.has(item.id)) {
      errors.push({ page: 'extras', message: `${where} repeats the id "${item.id}".` });
    }
    seen.add(item.id);
    if (!item.name.trim()) {
      errors.push({ page: 'extras', message: `${where} needs a name.` });
    }
    if (!Number.isInteger(item.minutes) || item.minutes < 0) {
      errors.push({ page: 'extras', message: `${item.name || where}: minutes must be a whole number, 0 or more.` });
    }
    if (!Number.isFinite(item.price) || item.price < 0) {
      errors.push({ page: 'extras', message: `${item.name || where}: price must be 0 or more.` });
    }
    if ((item.included ?? []).some((s) => !s.trim()) || (item.notIncluded ?? []).some((s) => !s.trim())) {
      errors.push({ page: 'extras', message: `${item.name || where}: remove empty bullets.` });
    }
  }
  if ((x?.items ?? []).length > 12) {
    errors.push({ page: 'extras', message: 'Offer at most 12 extras.' });
  }
  return errors;
}

/**
 * F17: a blank copy field means "use the app default", so publish it as unset instead of
 * as an empty string. Required values (extra names and descriptions) are left alone.
 */
function withoutBlankCopy(config: BookingConfig | undefined): BookingConfig | undefined {
  if (!config) return config;
  const strip = <T extends object>(value: T): T =>
    Object.fromEntries(
      Object.entries(value).filter(([, entry]) => typeof entry !== 'string' || entry.trim() !== ''),
    ) as T;
  const details = config.details
    ? {
        ...strip(config.details),
        // Nested frequency copy can be blank too; a blank means "use the default".
        frequencyOptions: config.details.frequencyOptions?.map((option) =>
          strip({ ...option }),
        ),
      }
    : undefined;

  return {
    ...config,
    ...(details ? { details } : {}),
    ...(config.extras ? { extras: strip(config.extras) } : {}),
  };
}

/**
 * Writes the texts and values edited on a service's `priced_item_selector` fields back
 * to the `service_options` catalogue. The catalogue stays the one source of truth for
 * item prices, so the app and the API charge exactly what the form shows.
 */
async function syncServiceItemOptions(serviceId: string, schema: FormSchema): Promise<void> {
  const selectors = fieldsOf(schema).filter((field) => field.type === 'priced_item_selector');
  const definedSelectors = selectors.filter((field) => Array.isArray(field.options));
  if (definedSelectors.length === 0) return;
  const { data: existingRows, error: existingError } = await supabase
    .from('service_options')
    .select('id, active, is_addon')
    .eq('service_id', serviceId);
  if (existingError) throw new Error(existingError.message);
  const existingIds = new Set((existingRows ?? []).map((row) => row.id));
  const referencedIds = new Set<string>();
  for (const field of definedSelectors) {
    for (let index = 0; index < (field.options ?? []).length; index += 1) {
      const option = (field.options ?? [])[index]!;
      referencedIds.add(option.id);
      const patch: {
        name: string;
        description?: string | null;
        price?: number;
        duration_minutes?: number;
        max_quantity?: number;
      } = { name: option.label.trim() };
      if (option.description !== undefined) patch.description = option.description.trim() || null;
      if (option.price !== undefined) patch.price = option.price;
      if (option.minutes !== undefined) patch.duration_minutes = option.minutes;
      if (option.maxQuantity !== undefined) patch.max_quantity = option.maxQuantity;
      if (existingIds.has(option.id)) {
        const { error } = await supabase
          .from('service_options')
          .update(patch)
          .eq('id', option.id)
          .eq('service_id', serviceId);
        if (error) throw new Error(error.message);
      } else {
        const { error } = await supabase.from('service_options').insert({
          id: option.id,
          service_id: serviceId,
          name: patch.name,
          description: patch.description ?? null,
          price: patch.price ?? 0,
          duration_minutes: patch.duration_minutes ?? 60,
          max_quantity: patch.max_quantity ?? 10,
          display_order: index,
          active: true,
        });
        if (error) throw new Error(error.message);
      }
    }
  }
  // Only clean up orphans when every selector owns an explicit list. Legacy selectors
  // with undefined options rely on all active non-addon items, and add-ons are never
  // touched here.
  if (definedSelectors.length === selectors.length) {
    const orphanIds = (existingRows ?? [])
      .filter((row) => row.active && !row.is_addon && !referencedIds.has(row.id))
      .map((row) => row.id);
    if (orphanIds.length > 0) {
      const { error } = await supabase
        .from('service_options')
        .update({ active: false })
        .eq('service_id', serviceId)
        .in('id', orphanIds);
      if (error) throw new Error(error.message);
    }
  }
}

/**
 * Saves a schema as a new version: the old current row is retired first so the unique
 * current-definition index holds, then the new row becomes current.
 */
export async function publishForm(
  owner: Pick<FormOwner, 'kind' | 'id'>,
  schema: FormSchema,
  createdBy: string | null,
): Promise<FormDefinitionRow> {
  if (owner.kind === 'service') {
    await syncServiceItemOptions(owner.id, schema);
  }
  const ownerFilter = owner.kind === 'default' ? 'is_default' : owner.kind === 'category' ? 'category_id' : 'service_id';
  const { data: current, error: readError } = await supabase
    .from('service_form_definitions')
    .select('id, version')
    .eq(ownerFilter, owner.kind === 'default' ? true : owner.id)
    .eq('is_current', true)
    .maybeSingle();
  if (readError) throw new Error(readError.message);

  const nextVersion = (current?.version ?? 0) + 1;
  const booking = withoutBlankCopy(schema.booking);

  if (current) {
    const { error: retireError } = await supabase
      .from('service_form_definitions')
      .update({ is_current: false })
      .eq('id', current.id);
    if (retireError) throw new Error(retireError.message);
  }

  const { data, error } = await supabase
    .from('service_form_definitions')
    .insert({
      service_id: owner.kind === 'service' ? owner.id : null,
      category_id: owner.kind === 'category' ? owner.id : null,
      is_default: owner.kind === 'default',
      version: nextVersion,
      schema: { ...schema, ...(booking ? { booking } : {}), version: nextVersion },
      is_current: true,
      created_by: createdBy,
    })
    .select('id, service_id, category_id, is_default, version, schema, is_current, created_at, created_by')
    .single();

  if (error || !data) {
    // Put the previous version back if the insert failed after retiring it.
    if (current) {
      await supabase
        .from('service_form_definitions')
        .update({ is_current: true })
        .eq('id', current.id);
    }
    throw new Error(error?.message ?? 'The new form version could not be saved.');
  }

  return mapDefinition(data);
}
