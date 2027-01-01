import { ugx } from '../utils/format';
import { serviceCategories } from './service-categories';

/**
 * Bundled catalogue (Workstream H, Section 14.2). Replaced by `GET /services` at the
 * backend stage; the shape below is the API shape, so a service added here shows up on
 * the Services tab, in search and in the booking flow with no screen code changed.
 */
export type ServiceItem = {
  id: string;
  name: string;
  description?: string;
  price: number;
  durationMinutes: number;
  maxQuantity: number;
  displayOrder?: number;
  /** Tab name for grouped items, e.g. Men's Wear for laundry. */
  group?: string;
};

export type ServiceImageFocus = 'top' | 'center' | 'bottom';

/** Anchor for cropping a service photo to a wide card. */
export const serviceImagePosition = (focus?: ServiceImageFocus) =>
  focus === 'center' ? { top: '50%' } : focus === 'bottom' ? { top: '80%' } : { top: '20%' };

export type Service = {
  slug: string;
  name: string;
  tagline: string;
  categoryId: string;
  subcategoryId?: string;
  /** D6: fixed price is paid at booking; hourly and quote are priced after confirmation. */
  pricingMode: 'fixed' | 'hourly' | 'quote';
  /** Set for `fixed` services; the amount payable at booking. */
  fixedPrice?: number;
  /**
   * The `price` stored on the dashboard for this service: the fixed amount, or the
   * per-hour rate when the pricing mode is `hourly`. Sent by `GET /services` as
   * `basePrice`; absent on the bundled fallback rows.
   */
  basePrice?: number;
  /** Default visit length used for scheduling; pickup orders also use it for the pickup visit. */
  durationMinutes?: number;
  /** `pickup` services collect items at the customer address and skip the visit scope steps. */
  bookingMode?: 'visit' | 'pickup';
  /** Extra percent added when a pickup order is marked express. */
  expressPercent?: number;
  /** Size-based fixed pricing: the title of the items step, e.g. "Choose your mattress size". */
  itemsTitle?: string;
  /** Size-based fixed pricing: the priced items the customer picks from (fixed services only). */
  items?: ServiceItem[];
  /** Position in Home > Most popular; the six lowest ranks are shown. */
  popularRank?: number;
  tag?: string;
  /** Remote image for catalogue cards/search rows (`GET /services`, Open item 18). */
  cardImage?: string;
  /** Part of the photo kept in view when the card crops it; empty means top. */
  imageFocus?: ServiceImageFocus;
  /** Overrides the category's form. */
  formSchemaId?: string;
  active: boolean;
};

export const services: readonly Service[] = [
  // Cleaning
  {
    slug: 'home-clean',
    name: 'Basic cleaning',
    tagline: 'Floors, surfaces, bathrooms and kitchens',
    tag: 'Popular',
    categoryId: 'cleaning',
    pricingMode: 'hourly',
    popularRank: 1,
    active: true,
  },
  {
    slug: 'deep-clean',
    name: 'Deep cleaning',
    tagline: 'A top-to-bottom reset for your home',
    categoryId: 'cleaning',
    pricingMode: 'hourly',
    popularRank: 2,
    active: true,
  },
  {
    slug: 'post-construction-clean',
    name: 'Post-construction cleaning',
    tagline: 'Dust, debris and paint splatter after a build',
    categoryId: 'cleaning',
    pricingMode: 'quote',
    active: true,
  },

  // Upholstery and carpets
  {
    slug: 'carpet-clean',
    name: 'Carpet cleaning',
    tagline: 'Deep extraction for rugs and fitted carpet',
    categoryId: 'upholstery',
    pricingMode: 'fixed',
    popularRank: 4,
    active: true,
  },
  {
    slug: 'sofa-clean',
    name: 'Sofa sets cleaning',
    tagline: 'Shampoo and extraction for every seat',
    categoryId: 'upholstery',
    pricingMode: 'hourly',
    popularRank: 3,
    active: true,
  },
  {
    slug: 'chair-clean',
    name: 'Dining chairs cleaning',
    tagline: 'Fabric and frame care for dining sets',
    categoryId: 'upholstery',
    pricingMode: 'hourly',
    active: true,
  },

  // Surface care
  {
    slug: 'pavers-clean',
    name: 'Pavers cleaning',
    tagline: 'Pressure washing for driveways and compounds',
    categoryId: 'surface-care',
    pricingMode: 'quote',
    active: true,
  },
  {
    slug: 'roof-clean',
    name: 'Roof tile cleaning',
    tagline: 'Moss, dust and stain removal from tiles',
    categoryId: 'surface-care',
    pricingMode: 'quote',
    active: true,
  },
  {
    slug: 'terrazzo-polish',
    name: 'Terrazzo and tile polishing',
    tagline: 'Grinding, sealing and shine restoration',
    categoryId: 'surface-care',
    pricingMode: 'quote',
    active: true,
  },

  // Pest control
  {
    slug: 'fumigation',
    name: 'Fumigation',
    tagline: 'Inspection, treatment and a follow-up visit',
    categoryId: 'pest-control',
    pricingMode: 'quote',
    popularRank: 5,
    active: true,
  },

  // Repairs and installations
  {
    slug: 'electrical-works',
    name: 'Electrical works',
    tagline: 'Sockets, lighting, wiring and fault-finding',
    categoryId: 'repairs',
    pricingMode: 'quote',
    active: true,
  },
  {
    slug: 'plumbing-works',
    name: 'Plumbing works',
    tagline: 'Leaks, fittings, drains and water heaters',
    categoryId: 'repairs',
    pricingMode: 'quote',
    active: true,
  },
  {
    slug: 'handyman-works',
    name: 'Handyman works',
    tagline: 'Mounting, repairs and small installations',
    categoryId: 'repairs',
    pricingMode: 'quote',
    active: true,
  },

  // Building and finishing
  {
    slug: 'tiling',
    name: 'Tiling',
    tagline: 'Floor and wall tiling, grouting and repairs',
    categoryId: 'building',
    pricingMode: 'quote',
    active: true,
  },
  {
    slug: 'painting',
    name: 'Painting',
    tagline: 'Interior and exterior painting and touch-ups',
    categoryId: 'building',
    pricingMode: 'quote',
    popularRank: 6,
    active: true,
  },
  {
    slug: 'renovation',
    name: 'Renovation works',
    tagline: 'Room refreshes and small building works',
    categoryId: 'building',
    pricingMode: 'quote',
    active: true,
  },

  // Outdoor and landscaping
  {
    slug: 'pavers-laying',
    name: 'Pavers laying',
    tagline: 'New paving for driveways and walkways',
    categoryId: 'outdoor',
    pricingMode: 'quote',
    active: true,
  },
  {
    slug: 'landscaping',
    name: 'Landscaping and grass cutting',
    tagline: 'Lawns, hedges and garden upkeep',
    categoryId: 'outdoor',
    pricingMode: 'quote',
    active: true,
  },

  // Kept for existing links and drafts, hidden from the catalogue (two inactive services).
  {
    slug: 'office-clean',
    name: 'Office cleaning',
    tagline: 'Desks, meeting rooms and shared kitchens',
    categoryId: 'cleaning',
    pricingMode: 'hourly',
    active: false,
  },
  {
    slug: 'move-out-clean',
    name: 'Move-in / move-out',
    tagline: 'Handover-ready cleaning',
    categoryId: 'cleaning',
    pricingMode: 'hourly',
    active: false,
  },
];

export { serviceCategories };

/**
 * Hourly rate for one service: the rate the desk saved on that service. No bundled
 * fallback is used, so a missing rate stays unset instead of showing a default.
 */
export const serviceHourlyRate = (service?: { basePrice?: number }): number | undefined =>
  service?.basePrice && service.basePrice > 0 ? service.basePrice : undefined;

/** Active items for an item-based fixed service; empty for every other service. */
export const activeServiceItems = (
  service?: Pick<Service, 'pricingMode' | 'items'> | null,
): ServiceItem[] => (service?.pricingMode === 'fixed' ? (service.items ?? []) : []);

/** True when the shown price covers labour only and materials/parts cost extra. */
export const isLabourOnlyPrice = (
  service?: Pick<Service, 'categoryId' | 'slug' | 'name'> | null,
): boolean => {
  if (!service) return false;
  if (service.categoryId === 'repairs') return true;
  const text = `${service.slug} ${service.name}`.toLowerCase();
  return /switch|socket|electrical|plumb|handyman|wiring|fixture|tap|pipe/.test(text);
};

/** Cheapest item price, or null when a service has no items. Zero-priced items are not a starting price. */
export const cheapestItemPrice = (
  service?: Pick<Service, 'pricingMode' | 'items'> | null,
): number | null => {
  const prices = activeServiceItems(service)
    .map((item) => item.price)
    .filter((price) => price > 0);
  return prices.length > 0 ? Math.min(...prices) : null;
};

/** Catalogue/card price wording for the three D6 pricing types. */
export const servicePriceLabel = (service: Service): string => {
  if (service.pricingMode === 'fixed') {
    const from = cheapestItemPrice(service);
    if (from !== null && Math.round(from) !== 0) return `From ${ugx(from)}`;
    const fixed = service.fixedPrice && Math.round(service.fixedPrice) !== 0 ? service.fixedPrice : null;
    if (fixed) {
      const isStartingPrice =
        service.slug === 'move-out-clean' || /move.?in/i.test(service.name) || isLabourOnlyPrice(service);
      return isStartingPrice ? `From ${ugx(fixed)}` : ugx(fixed);
    }
    return 'Fixed price';
  }
  if (service.pricingMode === 'quote') return 'Quote';
  const rate = serviceHourlyRate(service);
  return rate ? `From ${ugx(rate)}/hr` : 'Hourly rate';
};

export const activeServices = services.filter((service) => service.active);

export const serviceBySlug = (slug?: string): Service | undefined =>
  services.find((service) => service.slug === slug);

export const servicesByCategoryId = (categoryId: string): readonly Service[] =>
  activeServices.filter((service) => service.categoryId === categoryId);

/**
 * Services for Home > Most popular: the six lowest `popularRank` values, falling back
 * to the first six active services when no ranks are set.
 */
export const popularServices = (limit = 6): readonly Service[] =>
  [...activeServices]
    .sort((a, b) => (a.popularRank ?? Number.MAX_SAFE_INTEGER) - (b.popularRank ?? Number.MAX_SAFE_INTEGER))
    .slice(0, limit);
