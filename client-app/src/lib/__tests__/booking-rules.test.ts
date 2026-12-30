import { invalidPick, needsQuote, technicianCount, visibleFields } from '../booking-rules';

describe('booking rules', () => {
  const schema = {
    sections: [
      {
        fields: [
          { id: 'property', type: 'select', options: [{ id: 'apartment' }, { id: 'bungalow' }] },
          {
            id: 'rooms',
            type: 'priced_item_selector',
            showIf: { fieldId: 'property', op: 'eq', value: 'apartment' },
            options: [{ id: 'bedroom' }],
          },
        ],
      },
    ],
  } as any;

  it('hides fields when their parent is not answered', () => {
    expect(visibleFields(schema, {} as any).map((field) => field.id)).toEqual(['property']);
  });

  it('shows a conditional selector once its parent matches', () => {
    expect(visibleFields(schema, { property: 'apartment' } as any).map((field) => field.id)).toEqual([
      'property',
      'rooms',
    ]);
  });

  it('rejects a picked item that is no longer visible', () => {
    expect(invalidPick(schema, { property: 'bungalow' } as any, ['bedroom'])).toBe('bedroom');
  });

  it('caps technicians at the configured maximum', () => {
    expect(technicianCount({ enabled: true, max: 2 }, 9)).toBe(2);
    expect(technicianCount({ enabled: false }, 9)).toBe(1);
  });

  it('detects a quote answer', () => {
    const quoteSchema = {
      sections: [
        {
          fields: [
            {
              id: 'condition',
              type: 'select',
              options: [{ id: 'heavy', flagsQuote: true }],
            },
          ],
        },
      ],
    } as any;
    expect(needsQuote(quoteSchema, { condition: 'heavy' } as any)).toBe(true);
  });
});
