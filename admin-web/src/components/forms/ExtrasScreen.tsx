import type { FormSchema } from '@mobile/lib/form-schema';
import { pick, STAGE1_DEFAULTS as D } from '@mobile/lib/stage1-defaults';

import { cx } from '../../lib/format';

/** Mirrors the app's Stage 1 Extras page, driven by the working draft. */
export function ExtrasScreen({
  draft,
  mode,
  picked,
  onToggle,
  onEdit,
}: {
  draft: FormSchema;
  mode: 'edit' | 'customer';
  picked: string[];
  onToggle: (id: string) => void;
  onEdit: (key: string) => void;
}) {
  const x = draft.booking?.extras ?? {};
  const items = (x.items ?? []).filter((item) => item.active !== false);
  const edit = (key: string) => () => {
    if (mode === 'edit') onEdit(key);
  };

  return (
    <div>
      <h3 data-edit="extras.heading" onClick={edit('extras.heading')}>
        {pick(x.heading, D.extras.heading)}
      </h3>
      <p className="phone-hint-line" data-edit="extras.intro" onClick={edit('extras.intro')}>
        {pick(x.intro, D.extras.intro)}
      </p>

      {items.length === 0 ? (
        <p className="phone-empty">No active extras yet — add one in the editor.</p>
      ) : null}

      {items.map((item) => {
        const selected = picked.includes(item.id);
        return (
          <button
            key={item.id}
            type="button"
            className={cx('phone-freq', selected && 'is-on')}
            onClick={() => onToggle(item.id)}
          >
            <span>
              <strong>{item.name || 'Untitled extra'}</strong>
              {item.description ? <em>{item.description}</em> : null}
              <em>
                +{item.minutes} min · +{`UGX ${item.price.toLocaleString('en-UG')}`}
              </em>
            </span>
            <span className="phone-freq-badge">{selected ? 'Added' : 'Add'}</span>
          </button>
        );
      })}

      {x.footnote ? (
        <p className="phone-hint-line" data-edit="extras.footnote" onClick={edit('extras.footnote')}>
          {x.footnote}
        </p>
      ) : null}
    </div>
  );
}
