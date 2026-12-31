import { supabase } from './supabase';

/**
 * Catalogue data for Workstream D: categories, services and the skills used to
 * route jobs. Deactivation is the delete: bookings and form definitions keep
 * pointing at the rows, so nothing is hard-deleted from this screen.
 */

export type PricingType = 'fixed' | 'hourly' | 'quote';

/** Part of the photo the customer card keeps in view when it crops the image. */
export type ServiceImageFocus = 'top' | 'center' | 'bottom';

export type CatalogueCategory = {
  id: string;
  slug: string;
  name: string;
  description: string;
  imagePath: string | null;
  parentId: string | null;
  displayOrder: number;
  active: boolean;
};

export type CatalogueItem = {
  id: string;
  name: string;
  description: string;
  price: number;
  durationMinutes: number;
  maxQuantity: number;
  displayOrder: number;
  /** Tab name for grouped items, e.g. Men's Wear for laundry. */
  groupName: string | null;
  active: boolean;
};

export type CatalogueService = {
  id: string;
  slug: string;
  name: string;
  description: string;
  categoryId: string;
  imagePath: string | null;
  imageFocus: ServiceImageFocus | null;
  pricingType: PricingType;
  price: number;
  durationMinutes: number;
  /** Every skill the service requires; dispatch only offers technicians holding all of them. */
  requiredSkillIds: string[];
  popularRank: number | null;
  tag: string | null;
  /** Landing-page copy for the customer app; empty arrays mean "use the generic copy". */
  includes: string[];
  excludes: string[];
  highlights: string[];
  howItWorks: { title: string; body: string }[];
  prep: string[];
  /** Size-based fixed pricing: title of the items step, and the items themselves. */
  itemsTitle: string | null;
  items: CatalogueItem[];
  /** Hero icon tile (S3); `null` falls back to the category's look. */
  heroIcon: string | null;
  /** S10–S14 chips, banner and footer copy. */
  durationLabel: string | null;
  areaLabel: string | null;
  guarantee: string | null;
  ctaCaption: string | null;
  ctaLabel: string | null;
  faqs: ServiceFaq[];
  active: boolean;
};

export type ServiceFaq = { question: string; answer: string };

export type Skill = { id: string; name: string };

export type Catalogue = {
  categories: CatalogueCategory[];
  services: CatalogueService[];
  skills: Skill[];
};

export type CategoryInput = {
  id?: string;
  name: string;
  slug: string;
  description: string;
  imagePath: string | null;
  parentId: string | null;
  displayOrder: number;
  active: boolean;
};

export type ServiceItemInput = {
  id?: string;
  name: string;
  description?: string | null;
  price: number;
  durationMinutes: number;
  maxQuantity: number;
  displayOrder: number;
  groupName?: string | null;
  active: boolean;
};

export type ServiceInput = {
  id?: string;
  categoryId: string;
  name: string;
  slug: string;
  description: string;
  imagePath: string | null;
  imageFocus: ServiceImageFocus | null;
  pricingType: PricingType;
  price: number;
  durationMinutes: number;
  requiredSkillIds: string[];
  popularRank: number | null;
  tag: string | null;
  includes: string[];
  excludes: string[];
  highlights: string[];
  howItWorks: { title: string; body: string }[];
  prep: string[];
  heroIcon: string | null;
  durationLabel: string | null;
  areaLabel: string | null;
  guarantee: string | null;
  ctaCaption: string | null;
  ctaLabel: string | null;
  /** Size-based fixed pricing: step title and item rows (fixed services only). */
  itemsTitle?: string | null;
  items?: ServiceItemInput[];
  /** Kept so older screens can save FAQs; the Catalogue editor no longer edits them. */
  faqs?: ServiceFaq[];
  active: boolean;
};

const IMAGE_BUCKET = 'service-icons';

const numberOrZero = (value: number | string | null): number =>
  typeof value === 'string' ? Number(value) : (value ?? 0);

export const slugify = (value: string): string =>
  value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

const mapCategory = (row: {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  image_path: string | null;
  parent_id: string | null;
  display_order: number;
  active: boolean;
}): CatalogueCategory => ({
  id: row.id,
  slug: row.slug,
  name: row.name,
  description: row.description ?? '',
  imagePath: row.image_path,
  parentId: row.parent_id,
  displayOrder: row.display_order,
  active: row.active,
});

const mapService = (row: {
  id: string;
  slug: string | null;
  name: string;
  description: string | null;
  category_id: string;
  image_path: string | null;
  image_focus?: string | null;
  pricing_type: PricingType;
  price: number | string;
  duration_minutes: number;
  popular_rank: number | null;
  tag: string | null;
  active: boolean;
  includes: string[] | null;
  excludes: string[] | null;
  highlights: string[] | null;
  how_it_works: unknown;
  prep: string[] | null;
  hero_icon: string | null;
  duration_label: string | null;
  area_label: string | null;
  guarantee: string | null;
  cta_caption: string | null;
  cta_label: string | null;
  faqs: unknown;
  items_title?: string | null;
}, skillIds: string[], items: CatalogueItem[] = []): CatalogueService => ({
  id: row.id,
  slug: row.slug ?? row.id,
  name: row.name,
  description: row.description ?? '',
  categoryId: row.category_id,
  imagePath: row.image_path,
  imageFocus:
    row.image_focus === 'center' || row.image_focus === 'bottom' || row.image_focus === 'top'
      ? row.image_focus
      : null,
  pricingType: row.pricing_type,
  price: numberOrZero(row.price),
  durationMinutes: row.duration_minutes,
  requiredSkillIds: skillIds,
  popularRank: row.popular_rank,
  tag: row.tag,
  includes: row.includes ?? [],
  excludes: row.excludes ?? [],
  highlights: row.highlights ?? [],
  howItWorks: Array.isArray(row.how_it_works) ? row.how_it_works : [],
  prep: row.prep ?? [],
  heroIcon: row.hero_icon,
  durationLabel: row.duration_label,
  areaLabel: row.area_label,
  guarantee: row.guarantee,
  ctaCaption: row.cta_caption,
  ctaLabel: row.cta_label,
  itemsTitle: row.items_title ?? null,
  items,
  faqs: Array.isArray(row.faqs) ? row.faqs : [],
  active: row.active,
});

const fail = (message: string): never => {
  throw new Error(message);
};

/** Turns a Postgres unique violation into the field it collided on. */
const describeError = (error: { code?: string; message: string }, subject: string): string => {
  if (error.code === '23505') {
    return error.message.includes('slug')
      ? `That ${subject} slug is already in use. Pick another one.`
      : `That ${subject} already exists.`;
  }
  return error.message;
};

export async function loadCatalogue(): Promise<Catalogue> {
  const [categoriesRes, servicesRes, skillsRes, linksRes, optionsRes] = await Promise.all([
    supabase
      .from('categories')
      .select('id, slug, name, description, image_path, parent_id, display_order, active')
      .order('display_order')
      .order('name'),
    supabase
      .from('services')
      .select(
        'id, slug, name, description, category_id, image_path, image_focus, pricing_type, price, duration_minutes, popular_rank, tag, active, items_title, includes, excludes, highlights, how_it_works, prep, hero_icon, duration_label, area_label, guarantee, cta_caption, cta_label, faqs',
      )
      .order('name'),
    supabase.from('skills').select('id, name').order('name'),
    supabase.from('service_skills').select('service_id, skill_id'),
    supabase
      .from('service_options')
      .select('id, service_id, name, description, price, duration_minutes, max_quantity, display_order, group_name, active')
      .order('display_order')
      .order('name'),
  ]);

  const failure =
    categoriesRes.error ?? servicesRes.error ?? skillsRes.error ?? linksRes.error ?? optionsRes.error;
  if (failure) throw new Error(failure.message);

  const skillsByService = new Map<string, string[]>();
  for (const link of linksRes.data ?? []) {
    const list = skillsByService.get(link.service_id) ?? [];
    list.push(link.skill_id);
    skillsByService.set(link.service_id, list);
  }

  const itemsByService = new Map<string, CatalogueItem[]>();
  for (const row of optionsRes.data ?? []) {
    const list = itemsByService.get(row.service_id) ?? [];
    list.push({
      id: row.id,
      name: row.name,
      description: row.description ?? '',
      price: numberOrZero(row.price),
      durationMinutes: row.duration_minutes,
      maxQuantity: row.max_quantity,
      displayOrder: row.display_order,
      groupName: row.group_name ?? null,
      active: row.active,
    });
    itemsByService.set(row.service_id, list);
  }

  return {
    categories: (categoriesRes.data ?? []).map(mapCategory),
    services: (servicesRes.data ?? []).map((row) =>
      mapService(row, skillsByService.get(row.id) ?? [], itemsByService.get(row.id) ?? []),
    ),
    skills: (skillsRes.data ?? []).map((row) => ({ id: row.id, name: row.name })),
  };
}

const categoryColumns =
  'id, slug, name, description, image_path, parent_id, display_order, active';
const serviceColumns =
  'id, slug, name, description, category_id, image_path, image_focus, pricing_type, price, duration_minutes, popular_rank, tag, active, items_title, includes, excludes, highlights, how_it_works, prep, hero_icon, duration_label, area_label, guarantee, cta_caption, cta_label, faqs';

/** Replace the skills a service requires; an empty list means any technician. */
async function saveServiceSkills(serviceId: string, skillIds: string[]): Promise<void> {
  const { error: clearError } = await supabase
    .from('service_skills')
    .delete()
    .eq('service_id', serviceId);
  if (clearError) fail(clearError.message);

  if (skillIds.length === 0) return;
  const { error } = await supabase
    .from('service_skills')
    .insert(skillIds.map((skillId) => ({ service_id: serviceId, skill_id: skillId })));
  if (error) fail(error.message);
}

/**
 * Saves the item list for a fixed service. New rows are inserted, existing rows
 * are updated, and rows the caller dropped are deactivated (never deleted: a
 * booking may point at them).
 */
async function saveServiceItems(serviceId: string, items: ServiceItemInput[]): Promise<void> {
  const { data: existing, error: existingError } = await supabase
    .from('service_options')
    .select('id')
    .eq('service_id', serviceId);
  if (existingError) fail(existingError.message);
  const existingIds = new Set((existing ?? []).map((row) => row.id));
  const keptIds = new Set<string>();

  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    const payload = {
      service_id: serviceId,
      name: item.name.trim(),
      description: item.description?.trim() || null,
      price: item.price,
      duration_minutes: item.durationMinutes,
      max_quantity: item.maxQuantity,
      display_order: item.displayOrder ?? index,
      group_name: item.groupName?.trim() || null,
      active: item.active,
    };
    if (item.id && existingIds.has(item.id)) {
      keptIds.add(item.id);
      const { error } = await supabase.from('service_options').update(payload).eq('id', item.id);
      if (error) fail(describeError(error, 'item'));
    } else {
      const { error } = await supabase.from('service_options').insert(payload);
      if (error) fail(describeError(error, 'item'));
    }
  }

  const removed = [...existingIds].filter((id) => !keptIds.has(id));
  if (removed.length > 0) {
    const { error } = await supabase
      .from('service_options')
      .update({ active: false })
      .in('id', removed);
    if (error) fail(error.message);
  }
}

export async function saveCategory(input: CategoryInput): Promise<CatalogueCategory> {
  const payload = {
    slug: input.slug,
    name: input.name.trim(),
    description: input.description.trim() || null,
    image_path: input.imagePath,
    parent_id: input.parentId,
    display_order: input.displayOrder,
    active: input.active,
  };

  const query = input.id
    ? supabase.from('categories').update(payload).eq('id', input.id)
    : supabase.from('categories').insert(payload);

  const { data, error } = await query.select(categoryColumns).single();
  if (error) return fail(describeError(error, 'category'));
  if (!data) return fail('The category could not be saved.');
  return mapCategory(data);
}

export async function saveService(input: ServiceInput): Promise<CatalogueService> {
  const payload = {
    category_id: input.categoryId,
    name: input.name.trim(),
    slug: input.slug,
    description: input.description.trim() || null,
    image_path: input.imagePath,
    image_focus: input.imageFocus,
    pricing_type: input.pricingType,
    price: input.pricingType === 'quote' ? 0 : input.price,
    duration_minutes: input.durationMinutes,
    popular_rank: input.popularRank,
    tag: input.tag?.trim() || null,
    includes: input.includes.length ? input.includes : null,
    excludes: input.excludes.length ? input.excludes : null,
    highlights: input.highlights.length ? input.highlights : null,
    how_it_works: input.howItWorks.length ? input.howItWorks : null,
    prep: input.prep.length ? input.prep : null,
    hero_icon: input.heroIcon?.trim() || null,
    duration_label: input.durationLabel?.trim() || null,
    area_label: input.areaLabel?.trim() || null,
    guarantee: input.guarantee?.trim() || null,
    cta_caption: input.ctaCaption?.trim() || null,
    cta_label: input.ctaLabel?.trim() || null,
    // Left out entirely when the caller does not edit FAQs, so saving keeps the column.
    ...(input.faqs ? { faqs: input.faqs.length ? input.faqs : null } : {}),
    ...(input.itemsTitle !== undefined
      ? { items_title: input.itemsTitle?.trim() || null }
      : {}),
    active: input.active,
  };

  const query = input.id
    ? supabase.from('services').update(payload).eq('id', input.id)
    : supabase.from('services').insert(payload);

  const { data, error } = await query.select(serviceColumns).single();
  if (error) return fail(describeError(error, 'service'));
  if (!data) return fail('The service could not be saved.');
  await saveServiceSkills(data.id, input.requiredSkillIds);
  if (input.items !== undefined) await saveServiceItems(data.id, input.items);
  // The trigger sets `services.price` from the cheapest active item; re-read so the
  // editor shows the price the database now holds.
  const { data: fresh, error: freshError } = await supabase
    .from('services')
    .select(serviceColumns)
    .eq('id', data.id)
    .single();
  if (freshError) return fail(freshError.message);
  return mapService(fresh ?? data, input.requiredSkillIds);
}

/** Persists a new sibling order for categories (lower `display_order` first). */
export async function saveCategoryOrder(
  rows: readonly { id: string; displayOrder: number }[],
): Promise<void> {
  const results = await Promise.all(
    rows.map((row) =>
      supabase.from('categories').update({ display_order: row.displayOrder }).eq('id', row.id),
    ),
  );
  const failure = results.find((result) => result.error)?.error;
  if (failure) fail(failure.message);
}

export async function setCategoryActive(id: string, active: boolean): Promise<void> {
  const { error } = await supabase.from('categories').update({ active }).eq('id', id);
  if (error) fail(error.message);
}

export async function setServiceActive(id: string, active: boolean): Promise<void> {
  const { error } = await supabase.from('services').update({ active }).eq('id', id);
  if (error) fail(error.message);
}

/** Uploads to the public `service-icons` bucket and returns the stored object path. */
export async function uploadCatalogueImage(
  file: File,
  kind: 'category' | 'service',
  slug: string,
): Promise<string> {
  const extension = file.name.split('.').pop()?.toLowerCase() || 'jpg';
  const path = `${kind}/${slug || 'image'}-${Date.now()}.${extension}`;
  const { error } = await supabase.storage.from(IMAGE_BUCKET).upload(path, file, {
    cacheControl: '3600',
    upsert: false,
    contentType: file.type,
  });
  if (error) fail(`Image upload failed: ${error.message}`);
  return path;
}

/** `image_path` holds a bucket object path; older rows may hold a full URL. */
export const catalogueImageUrl = (path: string | null): string | null => {
  if (!path) return null;
  if (/^https?:\/\//.test(path)) return path;
  return supabase.storage.from(IMAGE_BUCKET).getPublicUrl(path).data.publicUrl;
};
