import type { FormSchema, FrequencyOptionConfig } from '@mobile/lib/form-schema';
import {
  AGREED_FREQUENCY_IDS,
  FREQUENCY_DEFAULTS,
  LEGACY_FREQUENCY_IDS,
  STAGE1_DEFAULTS as D,
  frequencyIdsFor,
  usesAgreedFrequency,
} from '@mobile/lib/stage1-defaults';

import { Field, Toggle } from '../ui';
import { defaultRateCard } from '../../lib/rate-card-defaults';
import { DefaultableField } from './DefaultableField';

type BookingPatch = {
  details?: Partial<NonNullable<FormSchema['booking']>['details']>;
  extras?: Partial<NonNullable<FormSchema['booking']>['extras']>;
};

/** Stage 1 · Details: the price card, frequency, materials and instructions copy. */
export function DetailsPageEditor({
  draft,
  patchBooking,
  errors,
}: {
  draft: FormSchema;
  patchBooking: (patch: BookingPatch) => void;
  errors: string[];
}) {
  const d = draft.booking?.details ?? {};
  const ids = frequencyIdsFor(d);
  const agreed = usesAgreedFrequency(d);

  const setFreq = (id: FrequencyOptionConfig['id'], patch: Partial<FrequencyOptionConfig>) => {
    const list = ids.map((fid) => d.frequencyOptions?.find((option) => option.id === fid) ?? { id: fid });
    patchBooking({
      details: { frequencyOptions: list.map((option) => (option.id === id ? { ...option, ...patch } : option)) },
    });
  };

  const setChoiceSet = (next: 'legacy' | 'agreed') => {
    const list = next === 'agreed' ? AGREED_FREQUENCY_IDS : LEGACY_FREQUENCY_IDS;
    patchBooking({ details: { frequencyOptions: list.map((id) => ({ id })) } });
  };

  return (
    <div className="editor-cards">
      <section className="editor-card">
        <h3>Price card</h3>
        <DefaultableField
          id="f-details.priceHeading"
          label="Price card heading"
          value={d.priceHeading ?? ''}
          placeholder={D.details.priceHeading}
          hint={`Fixed-price services show “${D.details.priceHeadingFixed}” by default.`}
          onChange={(value) => patchBooking({ details: { priceHeading: value } })}
        />
        <DefaultableField
          id="f-details.fixedPriceNote"
          label="Fixed-price note"
          multiline
          value={d.fixedPriceNote ?? ''}
          placeholder={D.details.fixedPriceNote}
          onChange={(value) => patchBooking({ details: { fixedPriceNote: value } })}
        />
        <DefaultableField
          id="f-details.hourlyNote"
          label="Hourly note"
          multiline
          value={d.hourlyNote ?? ''}
          placeholder={D.details.hourlyNote}
          onChange={(value) => patchBooking({ details: { hourlyNote: value } })}
        />
        <DefaultableField
          id="f-details.quoteNote"
          label="Custom-quote note"
          multiline
          value={d.quoteNote ?? ''}
          placeholder={D.details.quoteNote}
          onChange={(value) => patchBooking({ details: { quoteNote: value } })}
        />
        <DefaultableField
          id="f-details.reassurance"
          label="Reassurance line"
          value={d.reassurance ?? ''}
          placeholder={D.details.reassurance}
          onChange={(value) => patchBooking({ details: { reassurance: value } })}
        />
      </section>

      <section className="editor-card">
        <h3>How often</h3>
        <Field label="Show this section">
          <Toggle
            checked={d.showFrequency !== false}
            onChange={(value) => patchBooking({ details: { showFrequency: value } })}
            label="Show frequency"
          />
        </Field>
        <DefaultableField
          id="f-details.heading"
          label="Section heading"
          value={d.heading ?? ''}
          placeholder={D.details.heading}
          onChange={(value) => patchBooking({ details: { heading: value } })}
        />
        <DefaultableField
          id="f-details.recurringBanner"
          label="Recurring banner"
          value={d.recurringBanner ?? ''}
          placeholder={D.details.recurringBanner}
          onChange={(value) => patchBooking({ details: { recurringBanner: value } })}
        />
        <Field
          label="Frequency choices"
          hint="The new agreed choices are Once a week, Twice a week and Three times a week."
        >
          <select
            className="text-input"
            value={agreed ? 'agreed' : 'legacy'}
            onChange={(event) => setChoiceSet(event.target.value as 'legacy' | 'agreed')}
          >
            <option value="legacy">Legacy (One time, Weekly, Several times a week)</option>
            <option value="agreed">Agreed (Once a week, Twice a week, Three times a week)</option>
          </select>
        </Field>
        <Field label="Required">
          <span className="inline-field builder-toggle">
            <span>{d.frequencyRequired ? 'Customer must choose' : 'Optional'}</span>
            <Toggle
              checked={d.frequencyRequired === true}
              onChange={(value) => patchBooking({ details: { frequencyRequired: value } })}
              label="Require a frequency selection"
            />
          </span>
        </Field>
      </section>

      <section className="editor-card is-wide">
        <h3>Frequency cards</h3>
        <div className="editor-cards">
          {ids.map((id) => {
            const option = d.frequencyOptions?.find((item) => item.id === id) ?? { id };
            const def = FREQUENCY_DEFAULTS[id];
            const percent = Math.round((defaultRateCard.frequencyDiscounts[id] ?? 0) * 100);
            return (
              <fieldset key={id} className="editor-card freq-card">
                <legend>{def.title}</legend>
                <Toggle
                  checked={option.enabled !== false}
                  onChange={(value) => setFreq(id, { enabled: value })}
                  label={`Offer “${def.title}”`}
                />
                <DefaultableField
                  id={`f-details.freq.${id}.title`}
                  label="Title"
                  value={option.title ?? ''}
                  placeholder={def.title}
                  onChange={(value) => setFreq(id, { title: value })}
                />
                <DefaultableField
                  id={`f-details.freq.${id}.subtitle`}
                  label="Subtitle"
                  value={option.subtitle ?? ''}
                  placeholder={def.subtitle}
                  onChange={(value) => setFreq(id, { subtitle: value })}
                />
                <DefaultableField
                  id={`f-details.freq.${id}.benefit`}
                  label="Benefit line"
                  value={option.benefit ?? ''}
                  placeholder={def.benefit}
                  onChange={(value) => setFreq(id, { benefit: value })}
                />
                <DefaultableField
                  id={`f-details.freq.${id}.badge`}
                  label="Badge wording"
                  value={option.badge ?? ''}
                  placeholder={percent > 0 ? `${percent}% off` : 'No badge'}
                  hint="The percentage comes from the Rate card."
                  onChange={(value) => setFreq(id, { badge: value })}
                />
              </fieldset>
            );
          })}
        </div>
      </section>

      <section className="editor-card">
        <h3>Materials</h3>
        <Field label="Show this section">
          <Toggle
            checked={d.showMaterials !== false}
            onChange={(value) => patchBooking({ details: { showMaterials: value } })}
            label="Show materials"
          />
        </Field>
        <DefaultableField
          id="f-details.materialsLabel"
          label="Question"
          value={d.materialsLabel ?? ''}
          placeholder={D.details.materialsLabel}
          onChange={(value) => patchBooking({ details: { materialsLabel: value } })}
        />
        <DefaultableField
          id="f-details.materialsHint"
          label="Hint"
          multiline
          value={d.materialsHint ?? ''}
          placeholder={D.details.materialsHint}
          onChange={(value) => patchBooking({ details: { materialsHint: value } })}
        />
      </section>

      <section className="editor-card">
        <h3>Instructions</h3>
        <Field label="Show this section">
          <Toggle
            checked={d.showInstructions !== false}
            onChange={(value) => patchBooking({ details: { showInstructions: value } })}
            label="Show instructions"
          />
        </Field>
        <DefaultableField
          id="f-details.instructionsLabel"
          label="Question"
          value={d.instructionsLabel ?? ''}
          placeholder={D.details.instructionsLabel}
          onChange={(value) => patchBooking({ details: { instructionsLabel: value } })}
        />
        <DefaultableField
          id="f-details.instructionsPlaceholder"
          label="Placeholder"
          value={d.instructionsPlaceholder ?? ''}
          placeholder={D.details.instructionsPlaceholder}
          onChange={(value) => patchBooking({ details: { instructionsPlaceholder: value } })}
        />
        <Field label="Answer requirement" hint="Customer mode blocks Next until this is answered.">
          <Toggle
            checked={d.instructionsRequired === true}
            onChange={(value) => patchBooking({ details: { instructionsRequired: value } })}
            label="Customer must answer"
          />
        </Field>
      </section>

      {errors.length > 0 ? (
        <ul className="stage-errors">
          {errors.map((error) => (
            <li key={error}>{error}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
