import { FREQUENCY_CARDS, frequencyCards, showsExtrasPage } from '@/lib/booking-stages';
import type { BookingExtraConfig, BookingExtrasConfig } from '@/lib/form-schema';

/**
 * Booking.md Section 10 (client): the Details page's frequency cards and the rule that
 * sends the add-ons screen straight to the job scope when there is nothing to offer.
 */
describe('frequencyCards', () => {
  it('offers the bundled cards without a bundled discount when nothing is published', () => {
    const cards = frequencyCards(undefined);

    expect(cards.map((card) => card.value)).toEqual(['once', 'weekly', 'severalPerWeek']);
    expect(cards.find((card) => card.value === 'once')?.discount).toBeUndefined();
    // A discount badge only appears when the published form sends one.
    expect(cards.find((card) => card.value === 'weekly')?.discount).toBeUndefined();
    expect(cards.find((card) => card.value === 'severalPerWeek')?.discount).toBeUndefined();
  });

  it('hides an option the dashboard switched off', () => {
    const cards = frequencyCards({
      frequencyOptions: [
        { id: 'once', enabled: false },
        { id: 'weekly', enabled: true },
      ],
    });

    expect(cards.map((card) => card.value)).toEqual(['weekly', 'severalPerWeek']);
  });

  it('lets published copy override the title, subtitle, benefit and badge', () => {
    const cards = frequencyCards({
      frequencyOptions: [
        {
          id: 'weekly',
          title: 'Every week',
          subtitle: 'Same weekday',
          benefit: 'Same crew',
          badge: 'Save 12%',
        },
      ],
    });

    expect(cards.find((card) => card.value === 'weekly')).toEqual({
      value: 'weekly',
      title: 'Every week',
      subtitle: 'Same weekday',
      benefit: 'Same crew',
      discount: 'Save 12%',
    });
  });

  it('keeps the bundled copy for fields the dashboard left blank', () => {
    const cards = frequencyCards({ frequencyOptions: [{ id: 'weekly', title: 'Weekly plan' }] });
    const weekly = cards.find((card) => card.value === 'weekly');
    const fallback = FREQUENCY_CARDS.find((card) => card.value === 'weekly');

    expect(weekly?.title).toBe('Weekly plan');
    expect(weekly?.subtitle).toBe(fallback?.subtitle);
    expect(weekly?.benefit).toBe(fallback?.benefit);
  });

  it('offers the agreed choices when the form configures them', () => {
    const cards = frequencyCards({
      frequencyOptions: [
        { id: 'onceWeekly' },
        { id: 'twiceWeekly' },
        { id: 'threeTimesWeekly' },
      ],
    });

    expect(cards.map((card) => card.value)).toEqual([
      'onceWeekly',
      'twiceWeekly',
      'threeTimesWeekly',
    ]);
    expect(cards.map((card) => card.title)).toEqual([
      'Once a week',
      'Twice a week',
      'Three times a week',
    ]);
    expect(cards.every((card) => card.discount === undefined)).toBe(true);
  });
});

describe('showsExtrasPage', () => {
  const extra = (id: string, active?: boolean): BookingExtraConfig => ({
    id,
    name: `Inside ${id}`,
    description: `${id} description`,
    minutes: 30,
    price: 5_000,
    active,
  });

  it('is false when the service has published no extras at all', () => {
    expect(showsExtrasPage(undefined)).toBe(false);
  });

  it('is false when the desk switched the extras page off', () => {
    expect(showsExtrasPage({ enabled: false, items: [extra('oven')] })).toBe(false);
  });

  it('is false when every listed extra is switched off', () => {
    expect(showsExtrasPage({ items: [extra('oven', false), extra('fridge', false)] })).toBe(false);
  });

  it('is true as soon as one extra is offered', () => {
    expect(showsExtrasPage({ items: [extra('oven', false), extra('fridge', true)] })).toBe(true);
  });
});
