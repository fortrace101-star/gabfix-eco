import { ugx } from '../../lib/format';

/** The slice of a service draft the summary page actually renders (S1–S14). */
export type ServicePreviewDraft = {
  name: string;
  tag: string;
  description: string;
  pricingType: 'fixed' | 'hourly' | 'quote';
  price: string;
  durationMinutes: string;
  durationLabel: string;
  areaLabel: string;
  guarantee: string;
  ctaCaption: string;
  ctaLabel: string;
  includes: string[];
  excludes: string[];
  highlights: string[];
  prep: string[];
};

const bullets = (items: readonly string[], glyph: string, className: string) => {
  const rows = items.map((item) => item.trim()).filter(Boolean);
  if (rows.length === 0) return null;
  return (
    <ul className={`preview-bullets ${className}`}>
      {rows.map((item, index) => (
        <li key={`${glyph}-${index}`}>
          <span className="preview-glyph" aria-hidden="true">
            {glyph}
          </span>
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
};

const priceLine = (draft: ServicePreviewDraft): string => {
  const price = Number(draft.price);
  if (draft.pricingType === 'quote') return 'Quote on inspection';
  if (!Number.isFinite(price) || price <= 0) return draft.pricingType === 'hourly' ? 'Rate on request' : 'Price on request';
  return draft.pricingType === 'hourly' ? `${ugx(price)}/hr` : ugx(price);
};

const footerCaption = (draft: ServicePreviewDraft): string => {
  if (draft.ctaCaption.trim()) return draft.ctaCaption.trim();
  if (draft.pricingType === 'quote') return 'Quoted after your photos';
  if (draft.pricingType === 'hourly') return 'From, per hour';
  return 'Fixed price';
};

/**
 * A live copy of the customer's service summary page, rendered from the unsaved draft so
 * the copy can be checked before it goes live. Optional sections disappear when empty,
 * exactly as they do in the app.
 */
export function ServicePreview({
  draft,
  imageUrl,
  imageFocus,
}: {
  draft: ServicePreviewDraft;
  imageUrl: string | null;
  /** Which part of the photo stays in view when the card crops it. */
  imageFocus?: 'top' | 'center' | 'bottom';
}) {
  const objectPosition =
    imageFocus === 'center' ? '50% 50%' : imageFocus === 'bottom' ? '50% 80%' : '50% 20%';
  const name = draft.name.trim() || 'Service name';
  const duration = draft.durationLabel.trim() || (Number(draft.durationMinutes) > 0 ? `${draft.durationMinutes} min` : '');
  const area = draft.areaLabel.trim();
  const tag = draft.tag.trim();

  return (
    <aside className="service-preview" aria-label="Customer preview">
      <div className="service-preview-frame">
        <div className="service-preview-hero">
          {imageUrl ? (
            <img
              src={imageUrl}
              alt=""
              className="service-preview-image"
              style={{ objectPosition }}
            />
          ) : (
            <span className="service-preview-image service-preview-image-empty">No hero image</span>
          )}
        </div>

        <div className="service-preview-body">
          <div className="service-preview-title-row">
            <h3>{name}</h3>
            {tag ? <span className="service-preview-tag">{tag}</span> : null}
          </div>
          <p className="service-preview-price">{priceLine(draft)}</p>
          {draft.description.trim() ? (
            <p className="service-preview-intro">{draft.description.trim()}</p>
          ) : null}

          {bullets(draft.includes, '✓', 'preview-check')}
          {bullets(draft.excludes, '✕', 'preview-cross')}
          {bullets(draft.highlights, 'ℹ', 'preview-info')}
          {bullets(draft.prep, '☐', 'preview-box')}

          {duration || area ? (
            <div className="service-preview-chips">
              {duration ? <span>{duration}</span> : null}
              {area ? <span>{area}</span> : null}
            </div>
          ) : null}

          {draft.guarantee.trim() ? (
            <p className="service-preview-guarantee">{draft.guarantee.trim()}</p>
          ) : null}
        </div>

        <div className="service-preview-footer">
          <span>{footerCaption(draft)}</span>
          <span className="service-preview-button">{draft.ctaLabel.trim() || 'Book now'}</span>
        </div>
      </div>
      <p className="service-preview-caption">Customer view · updates as you type</p>
    </aside>
  );
}
