import { minimumDeposit, isValidDeposit, balanceAfterService } from '@/config/payments';
import { servicePriceLabel } from '@/config/services';
import {
  clearCustomExtras,
  itemLines,
  price,
  registerCustomExtras,
  type BookingDraft,
  type PriceableDraft,
} from '@/lib/pricing';

// Prices come from the server form definition; these extras stand in for it.
beforeEach(() => {
  registerCustomExtras([
    { id: 'laundry', name: 'Laundry', description: '', minutes: 30, price: 10_000 },
    { id: 'inside_fridge', name: 'Inside fridge', description: '', minutes: 30, price: 5_000 },
    { id: 'inside_oven', name: 'Inside oven', description: '', minutes: 30, price: 8_000 },
    { id: 'balcony', name: 'Balcony', description: '', minutes: 30, price: 6_000 },
  ]);
});

afterEach(() => {
  clearCustomExtras();
});

const draft = (overrides: Partial<PriceableDraft> = {}): PriceableDraft => ({
  details: { cleaners: 1, hours: 4, frequency: 'once', materials: false },
  addOns: [],
  pricing: { mode: 'hourly', hourlyPrice: 12_000 },
  ...overrides,
});

const withDetails = (
  details: Partial<BookingDraft['details']>,
  overrides: Partial<PriceableDraft> = {},
): PriceableDraft => ({
  ...draft(overrides),
  details: { ...draft().details, ...details },
});

describe('price', () => {
  it('charges the server hourly rate with no tax added', () => {
    const result = price(draft());
    expect(result.base).toBe(48_000);
    expect(result.materials).toBe(0);
    expect(result.frequencyDiscount).toBe(0);
    expect(result.total).toBe(48_000);
    expect(result.minutes).toBe(240);
  });

  it('uses the server rate for every booking length', () => {
    expect(price(withDetails({ hours: 2 })).base).toBe(24_000);
    expect(price(withDetails({ hours: 3 })).base).toBe(36_000);
    expect(price(withDetails({ hours: 8 })).base).toBe(96_000);
  });

  it('uses no bundled rate when the service has no hourly price', () => {
    expect(price(draft({ pricing: { mode: 'hourly' } })).base).toBe(0);
  });

  it('multiplies by cleaners, adds no guessed materials price and does not invent a frequency discount', () => {
    const result = price(
      withDetails({ hours: 2, cleaners: 2, frequency: 'weekly', materials: true }, { addOns: ['laundry'] }),
    );
    expect(result.base).toBe(48_000);
    expect(result.materials).toBe(0);
    expect(result.addOns).toBe(10_000);
    expect(result.frequencyDiscount).toBe(0);
    expect(result.total).toBe(58_000);
  });

  it('prices known add-ons and adds 30 minutes for each one', () => {
    const result = price(draft({ addOns: ['inside_fridge', 'inside_oven'] }));
    expect(result.addOns).toBe(13_000);
    expect(result.minutes).toBe(240 + 2 * 30);
  });

  it('ignores unknown add-on ids instead of guessing a price', () => {
    expect(price(draft({ addOns: ['not_a_real_add_on'] })).addOns).toBe(0);
  });

  it('previews no promo discount offline because campaign values come from the desk', () => {
    // No promo rates are bundled: the review screen takes the discount from
    // GET /promos/:code, so an offline preview cannot invent one.
    const withPromo = price(withDetails({ hours: 8 }, { promoCode: 'welcome20' }));
    expect(withPromo.promoDiscount).toBe(0);

    const unknown = price(withDetails({ hours: 8 }, { promoCode: 'FREESTUFF' }));
    expect(unknown.promoDiscount).toBe(0);
  });

  it('prices the fixed price plus each add-on, with no add-ons line (D6)', () => {
    const fixed = price(
      withDetails({ hours: 8, cleaners: 4, materials: true }, {
        pricing: { mode: 'fixed', fixedPrice: 85_000 },
        addOns: ['laundry'],
        promoCode: 'ANYCODE',
      }),
    );
    // Add-ons are folded into the fixed price so the total grows with each extra.
    expect(fixed.base).toBe(95_000);
    expect(fixed.materials).toBe(0);
    expect(fixed.addOns).toBe(10_000);
    expect(fixed.frequencyDiscount).toBe(0);
    // The local preview cannot know a desk-created code's value, so it discounts nothing.
    expect(fixed.promoDiscount).toBe(0);
    expect(fixed.total).toBe(95_000);
  });

  it('never returns fractional shillings', () => {
    const result = price(withDetails({ hours: 3, cleaners: 3, frequency: 'monthly', materials: true }, { promoCode: 'ANYCODE' }));
    for (const amount of [result.base, result.total, result.frequencyDiscount, result.promoDiscount]) {
      expect(Number.isInteger(amount)).toBe(true);
    }
  });
});

describe('deposit rules', () => {
  it('takes 30% of the total when that is above the floor', () => {
    expect(minimumDeposit(100_000)).toBe(30_000);
  });

  it('never asks for less than UGX 20,000', () => {
    expect(minimumDeposit(40_000)).toBe(20_000);
    expect(minimumDeposit(0)).toBe(20_000);
  });

  it('accepts a deposit between the minimum and the amount leaving UGX 1,000 due', () => {
    expect(isValidDeposit(100_000, 29_999)).toBe(false);
    expect(isValidDeposit(100_000, 30_000)).toBe(true);
    expect(isValidDeposit(100_000, 99_000)).toBe(true);
    expect(isValidDeposit(100_000, 99_001)).toBe(false);
  });

  it('rejects a non-numeric deposit', () => {
    expect(isValidDeposit(100_000, Number.NaN)).toBe(false);
  });

  it('leaves the rest of the total for after the service', () => {
    expect(balanceAfterService(100_000, 30_000)).toBe(70_000);
    expect(balanceAfterService(100_000, 120_000)).toBe(0);
  });

  it('matches the price function output', () => {
    const total = price({ details: { cleaners: 2, hours: 3, frequency: 'once', materials: true }, addOns: ['balcony'] }).total;
    expect(minimumDeposit(total)).toBe(Math.ceil(Math.max(0.3 * total, 20_000)));
  });
});

describe('item-based fixed pricing', () => {
  const pricingItems = [
    { id: 'single', name: 'Single', price: 30_000, durationMinutes: 45, maxQuantity: 10 },
    { id: 'double', name: 'Double', price: 45_000, durationMinutes: 60, maxQuantity: 10 },
    { id: 'king', name: 'King', price: 60_000, durationMinutes: 75, maxQuantity: 3 },
  ];

  const itemDraft = (
    items: { optionId: string; quantity: number }[],
    overrides: Partial<PriceableDraft> = {},
  ): PriceableDraft =>
    draft({
      pricing: { mode: 'fixed', fixedPrice: 30_000, items: pricingItems },
      items,
      details: { cleaners: 4, hours: 8, frequency: 'weekly', materials: true },
      ...overrides,
    });

  it('prices each item by quantity and adds the visit length', () => {
    const result = price(
      itemDraft([
        { optionId: 'single', quantity: 2 },
        { optionId: 'king', quantity: 1 },
      ]),
    );
    expect(result.base).toBe(120_000);
    expect(result.addOns).toBe(0);
    expect(result.materials).toBe(0);
    expect(result.frequencyDiscount).toBe(0);
    expect(result.total).toBe(120_000);
    expect(result.minutes).toBe(2 * 45 + 75);
  });

  it('adds add-ons once and adds their minutes', () => {
    const result = price(
      itemDraft(
        [
          { optionId: 'single', quantity: 2 },
          { optionId: 'king', quantity: 1 },
        ],
        { addOns: ['laundry'] },
      ),
    );
    expect(result.base).toBe(120_000);
    expect(result.addOns).toBe(10_000);
    expect(result.total).toBe(130_000);
    expect(result.minutes).toBe(2 * 45 + 75 + 30);
  });

  it('does not invent a promo discount offline', () => {
    const result = price(
      itemDraft([{ optionId: 'double', quantity: 1 }], { promoCode: 'ANYCODE' }),
    );
    expect(result.promoDiscount).toBe(0);
    expect(result.total).toBe(45_000);
  });

  it('lists picked item lines and ignores unknown ids', () => {
    const lines = itemLines(
      itemDraft([
        { optionId: 'single', quantity: 2 },
        { optionId: 'gone', quantity: 5 },
        { optionId: 'king', quantity: 0 },
      ]),
    );
    expect(lines).toEqual([
      { id: 'single', name: 'Single', quantity: 2, unitPrice: 30_000, amount: 60_000, durationMinutes: 45 },
    ]);
  });

  it('ignores the single fixed price once items are in use', () => {
    const withItems = price(itemDraft([{ optionId: 'single', quantity: 1 }]));
    const withoutItems = price(
      itemDraft([], { pricing: { mode: 'fixed', fixedPrice: 30_000, items: pricingItems } }),
    );
    expect(withItems.total).toBe(30_000);
    expect(withoutItems.total).toBe(0);
  });
});

describe('servicePriceLabel with items', () => {
  const base = {
    slug: 'mattress-clean',
    name: 'Mattress cleaning',
    tagline: '',
    categoryId: 'upholstery',
    pricingMode: 'fixed' as const,
    fixedPrice: 30_000,
    active: true,
  };

  it('shows "From" and the cheapest active item', () => {
    expect(
      servicePriceLabel({
        ...base,
        items: [
          { id: 'single', name: 'Single', price: 30_000, durationMinutes: 45, maxQuantity: 10 },
          { id: 'king', name: 'King', price: 60_000, durationMinutes: 75, maxQuantity: 3 },
        ],
      }),
    ).toBe('From UGX 30,000');
  });

  it('keeps the single fixed price when there are no items', () => {
    const { servicePriceLabel } = require('@/config/services');
    expect(servicePriceLabel({ ...base, items: [] })).toBe('UGX 30,000');
  });
});

