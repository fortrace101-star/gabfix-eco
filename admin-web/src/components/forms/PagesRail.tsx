import type { ReactNode } from 'react';
import type { FormSchema } from '@mobile/lib/form-schema';

import { cx } from '../../lib/format';
import type { PageRef } from '../../lib/forms';
import { Icon } from '../Icon';
import { StepsRail } from './StepsRail';

function PageButton({
  active,
  error,
  muted,
  onClick,
  children,
}: {
  active: boolean;
  error: number;
  muted?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={cx('page-row', active && 'is-selected', muted && 'is-muted')}
      aria-current={active ? 'page' : undefined}
      aria-label={error > 0 ? `${typeof children === 'string' ? children : 'Page'}, ${error} problem${error === 1 ? '' : 's'}` : undefined}
      onClick={onClick}
    >
      <span className="page-copy">
        <strong>{children}</strong>
      </span>
      {error > 0 ? <Icon name="alert" size={14} className="step-flag" /> : null}
    </button>
  );
}

/** Left pane: every editable page, Stage 1 first, then the Job scope steps. */
export function PagesRail({
  draft,
  active,
  onSelect,
  pricingErrors,
  extrasErrors,
  onAddTemplate,
  ctl,
}: {
  draft: FormSchema;
  active: PageRef;
  onSelect: (page: PageRef) => void;
  pricingErrors: string[];
  extrasErrors: string[];
  onAddTemplate: (templateId: string) => void;
  ctl: {
    errorsByStep: Record<string, string[]>;
    duplicateSection: (stepId: string) => void;
    deleteSection: (stepId: string) => void;
    moveSection: (stepId: string, direction: -1 | 1) => void;
    patchSettings: (patch: Partial<FormSchema>) => void;
  };
}) {
  const extrasOn = draft.booking?.extras?.enabled !== false;

  return (
    <aside className="workspace-rail pages-rail" aria-label="Booking pages">
      <p className="rail-stage">
        <span>1</span> Details
      </p>
      <PageButton
        active={active.stage === 'details' && active.page === 'pricing'}
        error={pricingErrors.length}
        onClick={() => onSelect({ stage: 'details', page: 'pricing' })}
      >
        Pricing &amp; frequency
      </PageButton>
      <PageButton
        active={active.stage === 'details' && active.page === 'extras'}
        error={extrasErrors.length}
        muted={!extrasOn}
        onClick={() => onSelect({ stage: 'details', page: 'extras' })}
      >
        Extras {!extrasOn ? <em>hidden</em> : null}
      </PageButton>

      <p className="rail-stage">
        <span>2</span> Job scope
      </p>
      <StepsRail
        draft={draft}
        selectedStepId={active.stage === 'scope' ? active.stepId : null}
        errorsByStep={ctl.errorsByStep}
        onSelect={(stepId) => onSelect({ stage: 'scope', stepId })}
        onAdd={onAddTemplate}
        onDuplicate={(stepId) => ctl.duplicateSection(stepId)}
        onDelete={(stepId) => ctl.deleteSection(stepId)}
        onMove={(stepId, direction) => ctl.moveSection(stepId, direction)}
        onPatchSettings={ctl.patchSettings}
      />

      <p className="rail-stage is-locked">
        <span>3–6</span> Schedule, Address, Summary, Payment
        <small>Same for every service</small>
      </p>
    </aside>
  );
}
