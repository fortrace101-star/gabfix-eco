import { registerFormSchema } from '@/config/form-schemas';
import { reconcileDraft, type LiveService } from '@/lib/draft-reconcile';
import type { FormSchema } from '@/lib/form-schema';
import type { BookingDraft } from '@/lib/pricing';

const previousSchema: FormSchema = {
  id: 'reconcile-prev',
  version: 1,
  heading: 'Tell us about the job',
  mediaRequired: false,
  mediaHint: '',
  sections: [
    {
      id: 'main',
      title: 'Job details',
      fields: [
        {
          id: 'size',
          type: 'select',
          label: 'Rough size',
          required: true,
          options: [
            { id: 'small', label: 'Small' },
            { id: 'large', label: 'Large' },
          ],
        },
        { id: 'describe', type: 'textarea', label: 'Describe the job', required: true },
      ],
    },
  ],
};

const liveSchema: FormSchema = {
  ...previousSchema,
  id: 'reconcile-live',
  version: 2,
  sections: [
    {
      id: 'main',
      title: 'Job details',
      fields: [
        {
          id: 'size',
          type: 'select',
          label: 'Rough size',
          required: true,
          options: [{ id: 'small', label: 'Small' }],
        },
        { id: 'describe', type: 'textarea', label: 'Describe the job', required: true },
      ],
    },
  ],
  booking: {
    details: {
      frequencyOptions: [
        { id: 'once', enabled: true },
        { id: 'weekly', enabled: false },
      ],
    },
    extras: {
      items: [{ id: 'deep-clean', name: 'Deep clean', description: '', minutes: 30, price: 1000 }],
    },
  },
};

const draft = (overrides: Partial<BookingDraft> = {}): BookingDraft => ({
  serviceSlug: 'plumbing',
  details: { cleaners: 1, hours: 4, frequency: 'weekly', materials: false },
  addOns: ['deep-clean', 'removed-extra'],
  scope: {
    schemaId: 'reconcile-prev',
    schemaVersion: 1,
    formDefinitionId: 'definition-1',
    answers: { size: 'large', describe: 'Kitchen sink leaks' },
  },
  ...overrides,
});

const live = (overrides: Partial<LiveService> = {}): LiveService => ({
  definition: { id: 'definition-2', version: 2, schema: liveSchema },
  ...overrides,
});

beforeAll(() => {
  registerFormSchema(previousSchema);
});

describe('reconcileDraft', () => {
  it('drops answers and extras the service no longer offers', () => {
    const result = reconcileDraft(draft(), live());

    expect(result.changed).toBe(true);
    expect(result.draft.scope?.answers).toEqual({ describe: 'Kitchen sink leaks' });
    expect(result.draft.addOns).toEqual(['deep-clean']);
    expect(result.draft.scope?.formDefinitionId).toBe('definition-2');
    expect(result.draft.scope?.schemaVersion).toBe(2);
    expect(result.notes).toEqual(
      expect.arrayContaining([
        '1 earlier answer no longer apply.',
        '1 extra no longer offered, removed from your booking.',
      ]),
    );
  });

  it('falls back to one time when the chosen frequency was switched off', () => {
    const result = reconcileDraft(draft(), live());
    expect(result.draft.details.frequency).toBe('once');
  });

  it('refreshes the pricing snapshot and names the new price', () => {
    const result = reconcileDraft(
      draft(),
      live({ pricing: { mode: 'fixed', fixedPrice: 50_000 }, priceLabel: 'UGX 50,000' }),
    );
    expect(result.draft.pricing).toEqual({ mode: 'fixed', fixedPrice: 50_000 });
    expect(result.notes).toContain('The price is now UGX 50,000.');
  });

  it('is idempotent once the draft carries the live definition and pricing', () => {
    const first = reconcileDraft(draft(), live({ pricing: { mode: 'fixed', fixedPrice: 50_000 } }));
    const second = reconcileDraft(first.draft, live({ pricing: { mode: 'fixed', fixedPrice: 50_000 } }));

    expect(second.changed).toBe(false);
    expect(second.notes).toEqual([]);
  });

  it('leaves a draft that already matches the live service alone', () => {
    const current = draft({
      details: { cleaners: 1, hours: 4, frequency: 'once', materials: false },
      addOns: ['deep-clean'],
      scope: {
        schemaId: 'reconcile-live',
        schemaVersion: 2,
        formDefinitionId: 'definition-2',
        answers: { size: 'small', describe: 'Kitchen sink leaks' },
      },
    });
    const result = reconcileDraft(current, live());

    expect(result.changed).toBe(false);
    expect(result.draft).toBe(current);
  });
});

describe('reconcileDraft with item-based fixed pricing', () => {
  it('drops items the service no longer offers and asks to choose again', () => {
    const pricing = {
      mode: 'fixed' as const,
      fixedPrice: 30_000,
      items: [
        { id: 'single', name: 'Single', price: 30_000, durationMinutes: 45, maxQuantity: 10 },
        { id: 'king', name: 'King', price: 60_000, durationMinutes: 75, maxQuantity: 3 },
      ],
    };
    const result = reconcileDraft(
      draft({
        pricing,
        items: [
          { optionId: 'single', quantity: 2 },
          { optionId: 'king', quantity: 1 },
        ],
      }),
      live({
        pricing: {
          ...pricing,
          items: [pricing.items[0]],
        },
        items: [{ id: 'single', maxQuantity: 10 }],
        priceLabel: 'From UGX 30,000',
      }),
    );

    expect(result.draft.items).toEqual([{ optionId: 'single', quantity: 2 }]);
    expect(result.notes).toContain('1 item no longer offered, choose again.');
  });

  it('drops every pick when the service has no active items left', () => {
    const result = reconcileDraft(
      draft({
        pricing: { mode: 'fixed', fixedPrice: 30_000 },
        items: [{ optionId: 'single', quantity: 1 }],
      }),
      live({ pricing: { mode: 'fixed', fixedPrice: 30_000 }, items: [] }),
    );
    expect(result.draft.items).toBeUndefined();
    expect(result.notes).toContain('1 item no longer offered, choose again.');
  });

  it('leaves drafts alone when the caller does not pass the live items', () => {
    const result = reconcileDraft(
      draft({ items: [{ optionId: 'single', quantity: 1 }] }),
      live(),
    );
    expect(result.draft.items).toEqual([{ optionId: 'single', quantity: 1 }]);
  });
});

