import type { BookingDetailsConfig } from '@/lib/form-schema';
import { validateDetails } from '@/lib/stage1-validation';

const config = (overrides: Partial<BookingDetailsConfig> = {}): BookingDetailsConfig => ({
  instructionsRequired: true,
  ...overrides,
});

describe('validateDetails', () => {
  it('does not require instructions when the flag is unset', () => {
    expect(validateDetails({}, {})).toEqual({});
  });

  it('does not require instructions when the flag is false', () => {
    expect(validateDetails({}, config({ instructionsRequired: false }))).toEqual({});
  });

  it('requires a trimmed, non-empty note when the flag is true', () => {
    expect(validateDetails({}, config()).instructions).toBe(
      'Tell us what the cleaner should know to continue.',
    );
    expect(validateDetails({ instructions: '   ' }, config()).instructions).toBeTruthy();
    expect(validateDetails({ instructions: 'Gate code is 2468' }, config())).toEqual({});
  });

  it('never requires instructions when the field is hidden', () => {
    expect(validateDetails({}, config({ showInstructions: false }))).toEqual({});
  });
});
