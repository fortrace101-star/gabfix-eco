import type { BookingDetailsConfig } from './form-schema';

/**
 * F16: Stage 1 validation. The admin toggle has always shown "Instructions required" as on
 * when the value is unset, while the app never read it. Enforcing unset-as-required would
 * suddenly force instructions on every existing service, so only an explicit `true` counts.
 */

export type DetailsInput = { instructions?: string };

export function validateDetails(
  details: DetailsInput,
  config: BookingDetailsConfig | undefined,
): Record<'instructions', string> | Record<string, never> {
  const errors: Record<string, string> = {};
  const shown = config?.showInstructions !== false;
  if (shown && config?.instructionsRequired === true && !(details.instructions ?? '').trim()) {
    errors.instructions = 'Tell us what the cleaner should know to continue.';
  }
  return errors as Record<'instructions', string> | Record<string, never>;
}
