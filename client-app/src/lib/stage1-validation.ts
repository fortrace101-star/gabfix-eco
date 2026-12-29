import type { BookingDetailsConfig } from './form-schema';

/**
 * F16: Stage 1 validation. The admin toggle has always shown "Instructions required" as on
 * when the value is unset, while the app never read it. Enforcing unset-as-required would
 * suddenly force instructions on every existing service, so only an explicit `true` counts.
 */

export type DetailsInput = { instructions?: string; frequency?: string };

export function validateDetails(
  details: DetailsInput,
  config: BookingDetailsConfig | undefined,
): Record<string, string> {
  const errors: Record<string, string> = {};
  const shown = config?.showInstructions !== false;
  if (shown && config?.instructionsRequired === true && !(details.instructions ?? '').trim()) {
    errors.instructions = 'Tell us what the cleaner should know to continue.';
  }

  // Frequency is only required when the form marks it required. The offered options
  // decide what counts as a valid answer, so a stale legacy value cannot slip through.
  if (config?.showFrequency !== false && config?.frequencyRequired === true) {
    const offered = (config.frequencyOptions ?? [])
      .filter((option) => option.enabled !== false)
      .map((option) => option.id);
    const chosen = details.frequency ?? '';
    const valid = offered.length > 0 ? (offered as string[]).includes(chosen) : chosen !== '';
    if (!valid) errors.frequency = 'Choose how often you need cleaning to continue.';
  }
  return errors;
}
