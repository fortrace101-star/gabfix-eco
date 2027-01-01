import { pricing, type Frequency } from '@/config/pricing';
import { formSchemaById } from '@/config/form-schemas';
import {
  selectedAddOnsPrice,
  selectedOptionPrice,
  suggestedMinutes,
  type BookingExtraConfig,
  type BookingScope,
} from '@/lib/form-schema';
import type { MomoNetwork } from '@/lib/momo';

/** Booking model from Gabfix_App_Ui_2.md, Section 3.5. Persisted by `src/store/booking.ts`. */
export type BookingFrequency =
  | Frequency
  | 'onceWeekly'
  | 'twiceWeekly'
  | 'threeTimesWeekly';

export type BookingCondition = 'light' | 'typical' | 'heavy';
export type BookingFocusArea = string;
export type BookingWorkstations = '1-5' | '6-15' | '16-40' | '40+';

/** Job-details answers, schema versioned (Section 14.4). Persisted by the booking store. */
export type { BookingScope };

export type BookingMediaItem = {
  id: string;
  uri: string;
  kind: 'image' | 'video';
  mimeType?: string;
  fileName?: string;
  durationSec?: number;
  sizeBytes?: number;
  /** Picker asset id, used to skip a duplicate pick. */
  assetId?: string;
  width?: number;
  height?: number;
  /** P8b media-slot id, so the job card can show "Photo of the leak" with its picture. */
  slotId?: string;
};

export type BookingMedia = {
  items: BookingMediaItem[];
  uploaded?: boolean;
};

export type BookingDetails = {
  cleaners: number;
  hours: number;
  frequency: BookingFrequency;
  materials: boolean;
  instructions?: string;
  technicians?: number;
  hoursConfirmed?: boolean;
  /** Pickup services: add the express same-day fee on top of the items total. */
  express?: boolean;
};

export type PaymentPlan = 'full_now' | 'after_service';
export type PaymentMethod = 'mtn_momo' | 'airtel_money' | 'visa_card' | 'cash';

export type BookingPayment = {
  plan: PaymentPlan;
  /** Method for the amount due at booking. Never cash. */
  method?: PaymentMethod;
  /** Method for the balance collected after the service. Any method, including cash. */
  balanceMethod: PaymentMethod;
  /** Local-form MoMo number per network (11.2). Each network keeps its own number. */
  payerPhones?: Partial<Record<MomoNetwork, string>>;
  /** Selected saved number id, or 'new', per network. */
  savedMomoIds?: Partial<Record<MomoNetwork, string | 'new'>>;
  /** Whether to save the entered number after an approved payment, per network. */
  saveNumber?: Partial<Record<MomoNetwork, boolean>>;
  depositAmount?: number;
  savedCardId?: string;
  /** Set on P12 when the customer ticks “Save this card”. */
  saveCard?: boolean;
};

export type BookingLocation = {
  addressId?: string;
  area: string;
  street: string;
  landmark?: string;
  lat?: number;
  lng?: number;
  propertyType: 'apartment' | 'house' | 'office';
  access?: string;
  contactName: string;
  contactPhone: string;
  /** Set when someone else will let the cleaner in (P11). */
  alternateContactName?: string;
  alternateContactPhone?: string;
};

export type BookingDraftStep =
  | 'details'
  | 'items'
  | 'scope'
  | 'add-ons'
  | 'schedule'
  | 'location'
  | 'review';

export type BookingItemChoice = { optionId: string; quantity: number };

export type BookingDraft = {
  serviceSlug: string;
  details: BookingDetails;
  addOns: string[];
  /** Size-based fixed pricing: picked items and quantities (item-based services only). */
  items?: BookingItemChoice[];
  /** P8b Job scope (Phase 2 Workstream B). */
  scope?: BookingScope;
  /** P8b scope media (Phase 2 Workstream B). */
  media?: BookingMedia;
  schedule?: { dateISO: string; startTime: string; repeatUntil?: string };
  location?: BookingLocation;
  promoCode?: string;
  /** P27 referral bonus applied by the desk on booking create. */
  referralCode?: string;
  /** Customer-visible booking note sent with the create request. */
  notes?: string;
  payment?: BookingPayment;
  /** P18: set when the draft was prefilled from an earlier booking. */
  rebookedFrom?: string;
  /** P18: “Book same cleaner” preference sent with the availability request. */
  /** D6 pricing type snapshot; absent on drafts created before this field existed. */
  pricing?: ServicePricing;
  /** `${definitionId}@${version}|${pricingJson}` already shown as the service-updated notice, so it appears only on the first open after an adjustment. */
  seenUpdateVersion?: string;
};

/** One priced item frozen on the draft, so the preview and receipts match the desk. */
export type ServicePricingItem = {
  id: string;
  name: string;
  price: number;
  durationMinutes: number;
  maxQuantity: number;
  /** Tab name for grouped items, e.g. Men's Wear for laundry. */
  group?: string;
};

/** D6 pricing snapshot stored on the draft so receipts keep the type they were booked with. */
export type ServicePricing = {
  mode: 'fixed' | 'hourly' | 'quote';
  fixedPrice?: number;
  /** Per-hour rate saved on the service; absent on drafts made before it was read. */
  hourlyPrice?: number;
  /** Size-based fixed pricing: active items of the service at the time the draft started. */
  items?: ServicePricingItem[];
  bookingMode?: 'visit' | 'pickup';
  expressPercent?: number;
  durationMinutes?: number;
};

/** Snapshot the D6 type onto a new draft so pricing survives payment and receipts. */
export const servicePricing = (service?: {
  pricingMode: ServicePricing['mode'];
  fixedPrice?: number;
  basePrice?: number;
  items?: readonly {
    id: string;
    name: string;
    price: number;
    durationMinutes: number;
    maxQuantity: number;
    group?: string;
  }[];
  bookingMode?: 'visit' | 'pickup';
  expressPercent?: number;
  durationMinutes?: number;
}): ServicePricing | undefined =>
  service
    ? {
        mode: service.pricingMode,
        fixedPrice: service.fixedPrice,
        hourlyPrice:
          service.pricingMode === 'hourly' && service.basePrice && service.basePrice > 0
            ? service.basePrice
            : undefined,
        bookingMode: service.bookingMode,
        expressPercent: service.expressPercent,
        durationMinutes: service.durationMinutes,
        items:
          service.pricingMode === 'fixed' && service.items && service.items.length > 0
            ? service.items.map((item) => ({
                id: item.id,
                name: item.name,
                price: item.price,
                durationMinutes: item.durationMinutes,
                maxQuantity: item.maxQuantity,
                group: item.group,
              }))
            : undefined,
      }
    : undefined;

export type PriceBreakdown = {
  base: number;
  materials: number;
  addOns: number;
  frequencyDiscount: number;
  promoDiscount: number;
  total: number;
  minutes: number;
};

export type PriceableDraft = Pick<BookingDraft, 'details' | 'addOns' | 'promoCode' | 'pricing'> &
  Pick<BookingDraft, 'items'> &
  Pick<BookingDraft, 'scope'>;

export type PricedItemLine = {
  id: string;
  name: string;
  quantity: number;
  unitPrice: number;
  amount: number;
  durationMinutes: number;
};

/** True when the draft is priced by picked items (a fixed service with active items). */
export const isItemPriced = (draft: Pick<PriceableDraft, 'pricing'>): boolean =>
  draft.pricing?.mode === 'fixed' && (draft.pricing.items?.length ?? 0) > 0;

/** Picked item lines priced from the draft's frozen item snapshot. */
export function itemLines(draft: PriceableDraft): PricedItemLine[] {
  const catalogue = draft.pricing?.items;
  if (!catalogue?.length) return [];
  const byId = new Map(catalogue.map((item) => [item.id, item]));
  return (draft.items ?? [])
    .map((choice) => {
      const item = byId.get(choice.optionId);
      const quantity = Math.max(0, Math.floor(Number(choice.quantity) || 0));
      if (!item || quantity < 1) return null;
      return {
        id: item.id,
        name: item.group ? `${item.name} (${item.group})` : item.name,
        quantity,
        unitPrice: item.price,
        amount: item.price * quantity,
        durationMinutes: item.durationMinutes,
      };
    })
    .filter((line): line is PricedItemLine => line !== null);
}

/**
 * Custom per-service extras registered from the remote form definition. Keyed by extra id.
 * Static add-ons ship copy only; their price comes from the server definition.
 */
const customExtras = new Map<string, BookingExtraConfig>();

export function registerCustomExtras(items: readonly BookingExtraConfig[] | undefined | null): void {
  if (!items) return;
  for (const item of items) {
    if (item?.id) customExtras.set(item.id, item);
  }
}

export function clearCustomExtras(): void {
  customExtras.clear();
}

export const customExtra = (id: string): BookingExtraConfig | undefined => customExtras.get(id);

/** Unknown ids are not priced; the UI only offers ids from the catalogue or registered extras. */
export const addOnPrice = (id: string): number => customExtras.get(id)?.price ?? 0;

/** Minutes an extra adds (custom extras may differ; static extras all use pricing.addOnMinutes). */
export const addOnMinutes = (id: string): number => {
  const custom = customExtras.get(id);
  if (custom) return custom.minutes;
  return pricing.addOnMinutes;
};

/** Frequency is informational for the customer; the server decides any price effect. */
const frequencyRate = (_frequency: BookingFrequency): number => 0;

/** Promo values come from the desk at review time; the local preview never invents one. */
const promoRate = (_code?: string): number => 0;

/**
 * Live preview of the booking total (Gabfix_App_Ui_2.md, Section 3.6). Prices are the
 * plain consideration for the service — no tax is added; the server remains the source
 * of truth.
 *
 * A fixed-price service is all-in: `POST /bookings` charges the catalogue price for the
 * job — no materials, add-on or VAT lines — and a promo discounts that same price. The
 * preview has to match it, or the review screen quotes a total the server never charges.
 */
export function price(draft: PriceableDraft): PriceBreakdown {
  const { cleaners, hours, frequency } = draft.details;
  const minutes =
    hours * 60 + draft.addOns.reduce((sum, id) => sum + addOnMinutes(id), 0);

  if (draft.pricing?.mode === 'fixed') {
    // D6: a fixed price is known in advance and does not depend on cleaners or hours.
    // Add-ons are priced into the fixed price, so the total grows with each extra.
    const addOnsTotal = draft.addOns.reduce((sum, id) => sum + addOnPrice(id), 0);

    // A chosen choose-one option with a price replaces the service price. Prices on
    // chosen choose-many options add to the final price.
    const optionSchema = draft.scope ? formSchemaById(draft.scope.schemaId) : undefined;
    const optionAnswers = draft.scope?.answers ?? {};
    const optionPrice = optionSchema
      ? selectedOptionPrice(optionSchema, optionAnswers)
      : undefined;
    const optionAddOns = optionSchema ? selectedAddOnsPrice(optionSchema, optionAnswers) : 0;

    // Size-based fixed pricing: the total is each item price x quantity, plus
    // add-ons once, minus promo. No materials, frequency discount or VAT.
    if (isItemPriced(draft)) {
      const picked = itemLines(draft);
      const itemsBase = picked.reduce((sum, line) => sum + line.amount, 0);
      const pickup = draft.pricing.bookingMode === 'pickup';
      const expressPercent = pickup ? (draft.pricing.expressPercent ?? 0) : 0;
      const express =
        pickup && draft.details.express === true && expressPercent > 0
          ? Math.round((itemsBase * expressPercent) / 100)
          : 0;
      // A choose-one option with a price stands in for the base when no item is picked,
      // the same way the server overrides a fixed line that has no item.
      const optionBase = picked.length === 0 ? (optionPrice ?? 0) : 0;
      const base = itemsBase + express + optionBase + optionAddOns;
      const promoDiscount = Math.round((base + addOnsTotal) * promoRate(draft.promoCode));
      return {
        base,
        materials: 0,
        addOns: addOnsTotal,
        frequencyDiscount: 0,
        promoDiscount,
        total: Math.max(0, base + addOnsTotal - promoDiscount),
        minutes: pickup
          ? (draft.pricing.durationMinutes ?? 60)
          : picked.reduce((sum, line) => sum + line.durationMinutes * line.quantity, 0) +
            (picked.length === 0 && optionSchema
              ? (suggestedMinutes(optionSchema, optionAnswers) ?? 0)
              : 0) +
            draft.addOns.reduce((sum, id) => sum + addOnMinutes(id), 0),
      };
    }

    const techs = draft.details.technicians ?? 1;
    const base = (optionPrice ?? draft.pricing.fixedPrice ?? 0) * techs + optionAddOns + addOnsTotal;
    const promoDiscount = Math.round(base * promoRate(draft.promoCode));
    return {
      base,
      materials: 0,
      addOns: addOnsTotal,
      frequencyDiscount: 0,
      promoDiscount,
      total: Math.max(0, base - promoDiscount),
      minutes,
    };
  }

  // The server saves the hourly rate on the service; no bundled tier table is used.
  const hourlyPrice = draft.pricing?.hourlyPrice ?? 0;
  const base = hourlyPrice * hours * cleaners;
  const materialsCost = 0;
  const addOns = draft.addOns.reduce((sum, id) => sum + addOnPrice(id), 0);
  const frequencyDiscount = Math.round((base + materialsCost) * frequencyRate(frequency));
  const subtotal = base + materialsCost + addOns - frequencyDiscount;
  const promoDiscount = Math.round(subtotal * promoRate(draft.promoCode));

  return {
    base,
    materials: materialsCost,
    addOns,
    frequencyDiscount,
    promoDiscount,
    total: subtotal - promoDiscount,
    minutes,
  };
}

export const emptyDraft = (serviceSlug: string, servicePricing?: ServicePricing): BookingDraft => ({
  serviceSlug,
  pricing: servicePricing,
  details: {
    cleaners: 1,
    hours: pricing.popularHours,
    frequency: 'once',
    materials: false,
  },
  addOns: [],
  media: { items: [], uploaded: false },
  notes: '',
});
