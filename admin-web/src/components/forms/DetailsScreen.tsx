import type { FrequencyId, FormSchema } from '@mobile/lib/form-schema';
import { frequencyCardsFrom, pick, STAGE1_DEFAULTS as D } from '@mobile/lib/stage1-defaults';

import { cx } from '../../lib/format';
import { defaultRateCard } from '../../lib/rate-card-defaults';

export type Stage1Answers = {
  frequency: FrequencyId;
  materials: boolean;
  instructions: string;
};

export type PreviewPricing = 'fixed' | 'hourly' | 'quote';

const percentFor = (id: FrequencyId) =>
  Math.round((defaultRateCard.frequencyDiscounts[id] ?? 0) * 100);

const money = (value: number) => `UGX ${value.toLocaleString('en-UG')}`;
const sampleHourlyRate = defaultRateCard.hourlyRates[defaultRateCard.hourlyRates.length - 1]?.rate ?? 0;

/** Mirrors the app's Stage 1 Details page, driven by the working draft. */
export function DetailsScreen({
  draft,
  mode,
  pricingMode,
  answers,
  onAnswers,
  onEdit,
}: {
  draft: FormSchema;
  mode: 'edit' | 'customer';
  pricingMode: PreviewPricing;
  answers: Stage1Answers;
  onAnswers: (patch: Partial<Stage1Answers>) => void;
  onEdit: (key: string) => void;
}) {
  const d = draft.booking?.details ?? {};
  const cards = frequencyCardsFrom(d, percentFor);
  const priceHeading =
    pricingMode === 'fixed'
      ? pick(d.priceHeading, D.details.priceHeadingFixed)
      : pick(d.priceHeading, D.details.priceHeading);
  const note =
    pricingMode === 'fixed'
      ? pick(d.fixedPriceNote, D.details.fixedPriceNote)
      : pricingMode === 'hourly'
        ? pick(d.hourlyNote, D.details.hourlyNote)
        : pick(d.quoteNote, D.details.quoteNote);
  const edit = (key: string) => () => {
    if (mode === 'edit') onEdit(key);
  };

  return (
    <div>
      <p className="phone-field-label" data-edit="details.priceHeading" onClick={edit('details.priceHeading')}>
        {priceHeading}
      </p>
      <div className="phone-price-card">
        <strong>
          {pricingMode === 'fixed'
            ? money(45000)
            : pricingMode === 'hourly'
              ? `${money(sampleHourlyRate)} per hour`
              : 'Custom quote'}
        </strong>
        <span data-edit="details.fixedPriceNote" onClick={edit('details.fixedPriceNote')}>
          {note}
        </span>
      </div>
      <p className="phone-hint-line" data-edit="details.reassurance" onClick={edit('details.reassurance')}>
        {pick(d.reassurance, D.details.reassurance)}
      </p>

      {d.showFrequency === false ? null : (
        <>
          <p className="phone-field-label" data-edit="details.heading" onClick={edit('details.heading')}>
            {pick(d.heading, D.details.heading)}
          </p>
          {cards.map((card) => (
            <button
              key={card.value}
              type="button"
              className={cx('phone-freq', answers.frequency === card.value && 'is-on')}
              onClick={() => onAnswers({ frequency: card.value })}
            >
              <span>
                <strong>{card.title}</strong>
                <em>{card.subtitle}</em>
                <em>{card.benefit}</em>
              </span>
              {card.discount ? <span className="phone-freq-badge">{card.discount}</span> : null}
            </button>
          ))}
          {answers.frequency !== 'once' ? (
            <p className="phone-hint-line" data-edit="details.recurringBanner" onClick={edit('details.recurringBanner')}>
              {pick(d.recurringBanner, D.details.recurringBanner)}
            </p>
          ) : null}
        </>
      )}

      {d.showMaterials === false ? null : (
        <>
          <p className="phone-field-label" data-edit="details.materialsLabel" onClick={edit('details.materialsLabel')}>
            {pick(d.materialsLabel, D.details.materialsLabel)}
          </p>
          <div className="phone-segment">
            {[
              { value: false, label: 'No' },
              { value: true, label: `Yes, +${money(defaultRateCard.materialsPerHour)}/hr` },
            ].map((option) => (
              <button
                key={String(option.value)}
                type="button"
                className={cx('phone-segment-btn', answers.materials === option.value && 'is-on')}
                onClick={() => onAnswers({ materials: option.value })}
              >
                {option.label}
              </button>
            ))}
          </div>
          <p className="phone-hint-line" data-edit="details.materialsHint" onClick={edit('details.materialsHint')}>
            {pick(d.materialsHint, D.details.materialsHint)}
          </p>
        </>
      )}

      {d.showInstructions === false ? null : (
        <>
          <p className="phone-field-label" data-edit="details.instructionsLabel" onClick={edit('details.instructionsLabel')}>
            {pick(d.instructionsLabel, D.details.instructionsLabel)}
          </p>
          <textarea
            className="phone-textarea"
            rows={3}
            maxLength={300}
            value={answers.instructions}
            placeholder={pick(d.instructionsPlaceholder, D.details.instructionsPlaceholder)}
            onChange={(event) => onAnswers({ instructions: event.target.value })}
          />
          {mode === 'customer' && d.instructionsRequired === true && !answers.instructions.trim() ? (
            <p className="phone-error">This answer is required.</p>
          ) : null}
        </>
      )}
    </div>
  );
}

export const detailsBlocked = (
  draft: FormSchema,
  mode: 'edit' | 'customer',
  answers: Stage1Answers,
) =>
  mode === 'customer' &&
  draft.booking?.details?.showInstructions !== false &&
  draft.booking?.details?.instructionsRequired === true &&
  !answers.instructions.trim();
