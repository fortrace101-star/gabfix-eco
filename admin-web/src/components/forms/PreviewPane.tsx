import { useMemo, useState } from 'react';
import { schemaLayout, type FormSchema, type FormValue } from '@mobile/lib/form-schema';

import type { PageRef, PreviewServiceItem } from '../../lib/forms';
import { cx } from '../../lib/format';
import { Icon } from '../Icon';
import { DetailsScreen, detailsBlocked, type PreviewPricing, type Stage1Answers } from './DetailsScreen';
import { ExtrasScreen } from './ExtrasScreen';
import { PhoneShell } from './PhoneShell';
import { collectScopeErrors, ScopeScreen } from './ScopeScreen';

/**
 * One phone that follows the active page. The body is a screen; the frame, stepper and
 * footer come from `PhoneShell`. All preview answers are local and never saved.
 */
export function PreviewPane({
  draft,
  active,
  pageIndex,
  total,
  onGo,
  onStep,
  mode,
  onMode,
  selectedFieldId,
  onSelectField,
  onEdit,
  onClose,
  notify,
  items,
  itemsTitle,
}: {
  draft: FormSchema;
  items: readonly PreviewServiceItem[];
  itemsTitle?: string | null;
  active: PageRef;
  pageIndex: number;
  total: number;
  onGo: (delta: number) => void;
  onStep: (stepId: string) => void;
  mode: 'edit' | 'customer';
  onMode: (mode: 'edit' | 'customer') => void;
  selectedFieldId: string | null;
  onSelectField: (fieldId: string | null) => void;
  onEdit: (key: string) => void;
  onClose?: () => void;
  notify?: (message: string) => void;
}) {
  const [answers, setAnswers] = useState<Record<string, FormValue>>({});
  const [mediaCounts, setMediaCounts] = useState<Record<string, number>>({});
  const [showErrors, setShowErrors] = useState(false);
  const [stage1, setStage1] = useState<Stage1Answers>({
    frequency: 'once',
    materials: false,
    instructions: '',
  });
  const [picked, setPicked] = useState<string[]>([]);
  const [itemCounts, setItemCounts] = useState<Record<string, number>>({});
  const [pricingMode, setPricingMode] = useState<PreviewPricing>('fixed');
  const [resetKey, setResetKey] = useState(0);

  const sections = draft.sections;
  const paged = schemaLayout(draft) === 'steps' && sections.length > 1;
  const stepIndex = Math.max(
    sections.findIndex((section) => section.id === (active.stage === 'scope' ? active.stepId : '')),
    0,
  );

  const scopeShown = useMemo(
    () => (paged ? (sections[stepIndex] ? [sections[stepIndex]] : []) : sections),
    [paged, sections, stepIndex],
  );

  const resetAnswers = () => {
    setAnswers({});
    setMediaCounts({});
    setShowErrors(false);
    setStage1({ frequency: 'once', materials: false, instructions: '' });
    setPicked([]);
    setItemCounts({});
    setResetKey((value) => value + 1);
  };

  const onNext = () => {
    if (active.stage === 'details' && detailsBlocked(draft, mode, stage1)) {
      notify?.('The customer must answer the instructions field before continuing.');
      return;
    }
    if (active.stage === 'scope' && mode === 'customer') {
      const found = collectScopeErrors(draft, scopeShown, answers, mediaCounts);
      const count = Object.keys(found).length;
      if (count > 0) {
        setShowErrors(true);
        notify?.(`${count} required answer${count === 1 ? '' : 's'} still missing on this step.`);
        return;
      }
    }
    setShowErrors(false);
    if (pageIndex < total - 1) {
      onGo(1);
      return;
    }
    notify?.('Next stage is not part of this form — the app continues to Schedule.');
  };

  const pageLabel =
    active.stage === 'details'
      ? active.page === 'pricing'
        ? 'Details'
        : 'Extras'
      : `Job scope · step ${stepIndex + 1} of ${sections.length}`;

  const title =
    active.stage === 'details' ? 'Job details' : active.stage === 'scope' ? 'Job scope' : 'Booking';

  return (
    <div className="workspace-preview">
      <header className="preview-overlay-head">
        <span>Preview</span>
        <button
          type="button"
          className="preview-overlay-close"
          aria-label="Close preview"
          onClick={onClose}
        >
          <Icon name="close" size={16} />
        </button>
      </header>
      {active.stage === 'details' && active.page === 'pricing' ? (
        <label className="preview-mock">
          <span>Preview as</span>
          <select
            className="text-input"
            value={pricingMode}
            onChange={(event) => setPricingMode(event.target.value as PreviewPricing)}
          >
            <option value="fixed">Fixed price</option>
            <option value="hourly">Hourly</option>
            <option value="quote">Custom quote</option>
          </select>
        </label>
      ) : null}

      <PhoneShell
        mode={mode}
        onMode={onMode}
        stageIndex={active.stage === 'details' ? 0 : 1}
        title={title}
        pageLabel={pageLabel}
        backDisabled={pageIndex === 0}
        onBack={pageIndex > 0 ? () => onGo(-1) : undefined}
        onNext={onNext}
        nextLabel={pageIndex >= total - 1 ? 'Continue to schedule' : 'Next'}
        ariaLabel={`Customer preview, ${pageLabel}`}
        under={
          <>
            {active.stage === 'scope' && paged ? (
              <div className="phone-dots" role="tablist" aria-label="Preview steps">
                {sections.map((section, dotIndex) => (
                  <button
                    key={section.id}
                    type="button"
                    role="tab"
                    aria-selected={dotIndex === stepIndex}
                    aria-label={`Step ${dotIndex + 1}: ${section.title}`}
                    className={cx('phone-dot', dotIndex === stepIndex && 'is-on')}
                    onClick={() => onStep(section.id)}
                  />
                ))}
              </div>
            ) : null}
            <span className="phone-under-label">
              {pageIndex + 1} / {total}
            </span>
            <button type="button" className="text-btn" onClick={resetAnswers}>
              Reset answers
            </button>
          </>
        }
      >
        {active.stage === 'details' && active.page === 'pricing' ? (
          <DetailsScreen
            draft={draft}
            mode={mode}
            pricingMode={pricingMode}
            answers={stage1}
            onAnswers={(patch) => setStage1((current) => ({ ...current, ...patch }))}
            onEdit={onEdit}
          />
        ) : null}
        {active.stage === 'details' && active.page === 'extras' ? (
          <ExtrasScreen
            draft={draft}
            mode={mode}
            picked={picked}
            onToggle={(id) =>
              setPicked((current) =>
                current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
              )
            }
            onEdit={onEdit}
          />
        ) : null}
        {active.stage === 'scope' ? (
          <ScopeScreen
            draft={draft}
            stepId={active.stepId}
            mode={mode}
            answers={answers}
            onAnswer={(fieldId, value) => {
              setAnswers((current) => ({ ...current, [fieldId]: value }));
              setShowErrors(false);
            }}
            mediaCounts={mediaCounts}
            onAddMedia={(fieldId, max) =>
              setMediaCounts((current) => ({
                ...current,
                [fieldId]: Math.min((current[fieldId] ?? 0) + 1, max),
              }))
            }
            showErrors={showErrors}
            selectedFieldId={selectedFieldId}
            onSelectField={onSelectField}
            resetKey={resetKey}
            items={items}
            itemsTitle={itemsTitle}
            itemCounts={itemCounts}
            onItemCount={(itemId, next) =>
              setItemCounts((current) => ({ ...current, [itemId]: next }))
            }
          />
        ) : null}
      </PhoneShell>
    </div>
  );
}
