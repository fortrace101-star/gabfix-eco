import { reconcileDraft } from '@/lib/draft-reconcile';
import { buildRebookDraft } from '@/lib/rebook';
import type { SavedBooking } from '@/store/bookings';

const booking: SavedBooking = {
  id: 'GBX-REBOOK-1',
  serviceSlug: 'mattress-clean',
  serviceName: 'Mattress cleaning',
  status: 'completed',
  createdAtISO: '2026-12-20T09:00:00.000Z',
  dateISO: '2026-12-20',
  startTime: '09:00',
  hours: 4,
  cleaners: 1,
  total: 120_000,
  paid: 120_000,
  balance: 0,
  rebook: {
    pricing: {
      mode: 'fixed',
      fixedPrice: 30_000,
      items: [
        { id: 'single', name: 'Single', price: 30_000, durationMinutes: 45, maxQuantity: 10 },
        { id: 'king', name: 'King', price: 60_000, durationMinutes: 75, maxQuantity: 3 },
      ],
    },
    details: { cleaners: 1, hours: 4, frequency: 'once', materials: false },
    addOns: ['laundry'],
    items: [
      { optionId: 'single', quantity: 2 },
      { optionId: 'king', quantity: 1 },
    ],
  },
};

describe('rebook with item-based fixed pricing', () => {
  it('keeps the picked items on the fresh draft', () => {
    const draft = buildRebookDraft(booking);
    expect(draft.items).toEqual([
      { optionId: 'single', quantity: 2 },
      { optionId: 'king', quantity: 1 },
    ]);
  });

  it('asks the customer to choose again when a rebooked item was deactivated', () => {
    const draft = buildRebookDraft(booking);
    const live = {
      definition: {
        id: 'def-1',
        version: 1,
        schema: { id: 'rebook-schema', version: 1, heading: '', mediaRequired: false, mediaHint: '', sections: [] },
      },
      pricing: {
        mode: 'fixed' as const,
        fixedPrice: 30_000,
        items: [{ id: 'single', name: 'Single', price: 30_000, durationMinutes: 45, maxQuantity: 10 }],
      },
      items: [{ id: 'single', maxQuantity: 10 }],
      priceLabel: 'From UGX 30,000',
    };
    const result = reconcileDraft(draft, live);
    expect(result.draft.items).toEqual([{ optionId: 'single', quantity: 2 }]);
    expect(result.notes).toContain('1 item no longer offered, choose again.');
  });
});
