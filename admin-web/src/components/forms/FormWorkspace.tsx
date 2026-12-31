import { useEffect, useMemo, useState } from 'react';
import type { FormSchema } from '@mobile/lib/form-schema';

import {
  STEP_TEMPLATES,
  orderedPages,
  samePage,
  validateBooking,
  type PageRef,
  type PreviewServiceItem,
} from '../../lib/forms';
import { useFormDraft } from '../../lib/use-form-draft';
import { Icon } from '../Icon';
import { Button, StatusChip } from '../ui';
import { DetailsPageEditor } from './DetailsPageEditor';
import { ExtrasPageEditor } from './ExtrasPageEditor';
import { Inspector } from './Inspector';
import { PagesRail } from './PagesRail';
import { PreviewPane } from './PreviewPane';

const countChanges = (base: FormSchema, draft: FormSchema): number => {
  let changes = 0;
  for (const key of ['heading', 'mediaHint', 'mediaRequired', 'layout'] as const) {
    if (base[key] !== draft[key]) changes += 1;
  }
  if (JSON.stringify(base.booking ?? {}) !== JSON.stringify(draft.booking ?? {})) changes += 1;
  const baseSections = new Map(base.sections.map((section) => [section.id, section]));
  for (const section of draft.sections) {
    const original = baseSections.get(section.id);
    if (!original) {
      changes += 1 + section.fields.length;
      continue;
    }
    if (original.title !== section.title) changes += 1;
    const baseFields = new Map(original.fields.map((field) => [field.id, field]));
    for (const field of section.fields) {
      const before = baseFields.get(field.id);
      if (!before) changes += 1;
      else if (JSON.stringify(before) !== JSON.stringify(field)) changes += 1;
    }
    changes += original.fields.filter((field) => !section.fields.some((item) => item.id === field.id)).length;
  }
  changes += base.sections.filter(
    (section) => !draft.sections.some((item) => item.id === section.id),
  ).length;
  return changes;
};

const pageKey = (page: PageRef): string =>
  page.stage === 'details' ? `details:${page.page}` : `scope:${page.stepId}`;

/**
 * The editing workspace: pages on the left, the editor in the middle and one phone that
 * follows the active page, all reading one working draft.
 */
export function FormWorkspace({
  title,
  subtitle,
  source,
  publishedVersion,
  busy,
  baseSchema,
  onPublish,
  notify,
  items = [],
  itemsTitle,
}: {
  title: string;
  subtitle: string;
  source: 'own' | 'inherited' | 'new';
  publishedVersion: number | null;
  busy: boolean;
  baseSchema: FormSchema;
  onPublish: (schema: FormSchema) => void;
  notify?: (message: string) => void;
  items?: readonly PreviewServiceItem[];
  itemsTitle?: string | null;
}) {
  const ctl = useFormDraft(baseSchema);
  const [active, setActive] = useState<PageRef>({ stage: 'details', page: 'pricing' });
  const [fieldId, setFieldId] = useState<string | null>(null);
  const [mode, setMode] = useState<'edit' | 'customer'>('edit');
  const [previewEpoch, setPreviewEpoch] = useState(0);
  const [showPreview, setShowPreview] = useState(
    () => typeof window !== 'undefined' && window.innerWidth >= 1600,
  );



  const pages = useMemo(() => orderedPages(ctl.draft), [ctl.draft]);
  const pageIndex = Math.max(
    pages.findIndex((page) => samePage(page, active)),
    0,
  );
  const go = (delta: number) =>
    setActive(pages[Math.min(Math.max(pageIndex + delta, 0), pages.length - 1)]);

  const changes = useMemo(() => countChanges(baseSchema, ctl.draft), [baseSchema, ctl.draft]);
  const bookingErrors = useMemo(() => validateBooking(ctl.draft), [ctl.draft]);
  const pricingErrors = bookingErrors.filter((error) => error.page === 'pricing').map((error) => error.message);
  const extrasErrors = bookingErrors.filter((error) => error.page === 'extras').map((error) => error.message);

  const firstErrorStep = useMemo(() => {
    const entry = ctl.draft.sections.find(
      (section) => (ctl.errorsByStep[section.id] ?? []).length > 0,
    );
    return entry?.id ?? null;
  }, [ctl.draft.sections, ctl.errorsByStep]);

  const scopeErrors = ctl.errors;
  const totalErrors = bookingErrors.length + scopeErrors.length;

  const firstErrorMessage = bookingErrors[0]?.message ?? ctl.errors[0];
  const errorPage: PageRef | null =
    bookingErrors[0]?.page === 'pricing'
      ? { stage: 'details', page: 'pricing' }
      : bookingErrors[0]?.page === 'extras'
        ? { stage: 'details', page: 'extras' }
        : firstErrorStep
          ? { stage: 'scope', stepId: firstErrorStep }
          : null;

  const selectStep = (stepId: string) => {
    setActive({ stage: 'scope', stepId });
    setFieldId(null);
  };

  const addTemplate = (templateId: string) => {
    const template = STEP_TEMPLATES.find((item) => item.id === templateId);
    if (!template) return;
    const id = ctl.addSection(template.build(new Set(ctl.draft.sections.map((section) => section.id))));
    if (id) selectStep(id);
  };

  const duplicateStep = (id: string) => {
    const copy = ctl.duplicateSection(id);
    if (copy) selectStep(copy);
  };

  const deleteStep = (id: string) => {
    const remaining = ctl.draft.sections.filter((section) => section.id !== id);
    ctl.deleteSection(id);
    setFieldId(null);
    const next = remaining[0]?.id;
    if (!next) return;
    if (active.stage === 'scope' && active.stepId === id) selectStep(next);
  };

  /** Focus the editor input that matches a clicked preview element. */
  const editFromPreview = (key: string) => {
    if (key.startsWith('step:')) {
      selectStep(key.slice('step:'.length));
      return;
    }
    const group = key.split('.')[0];
    if (group === 'details') setActive({ stage: 'details', page: 'pricing' });
    if (group === 'extras') setActive({ stage: 'details', page: 'extras' });
    requestAnimationFrame(() => {
      const element = document.getElementById(`f-${key}`);
      element?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      element?.focus?.({ preventScroll: true });
    });
  };

  useEffect(() => {
    if (!ctl.dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [ctl.dirty]);

  useEffect(() => {
    if (!showPreview) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShowPreview(false);
    };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [showPreview]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (event.key !== '[' && event.key !== ']') return;
      event.preventDefault();
      go(event.key === ']' ? 1 : -1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // The handler only reads the current page list and index.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pages, pageIndex]);

  return (
    <section className="form-workspace" aria-label="Booking form workspace">
      <div className="workspace-bar">
        <div className="workspace-id">
          <p className="eyebrow">
            {source === 'own'
              ? 'Service override'
              : source === 'inherited'
                ? 'Inherited from category'
                : 'New form'}
          </p>
          <h1>{title}</h1>
          <p>{subtitle}</p>
        </div>

        <div className="workspace-actions">
          {publishedVersion ? (
            <StatusChip label={`v${publishedVersion} live`} tone="success" />
          ) : (
            <StatusChip label="Not published" tone="warning" />
          )}

          {totalErrors > 0 ? (
            <button
              type="button"
              className="draft-chip is-error"
              onClick={() => {
                if (errorPage) setActive(errorPage);
              }}
              title={firstErrorMessage}
            >
              <Icon name="alert" size={13} />
              {totalErrors} error{totalErrors === 1 ? '' : 's'}
            </button>
          ) : ctl.dirty ? (
            <span className="draft-chip is-unsaved" aria-live="polite">
              <span className="draft-dot" /> Unsaved · {changes} change{changes === 1 ? '' : 's'}
            </span>
          ) : (
            <span className="draft-chip" aria-live="polite">
              Saved
            </span>
          )}

          <Button
            icon="refresh"
            disabled={!ctl.dirty || busy}
            onClick={() => {
              ctl.reset();
              setFieldId(null);
              setActive({ stage: 'details', page: 'pricing' });
              setPreviewEpoch((value) => value + 1);
            }}
          >
            Discard
          </Button>
          <Button
            icon="eye"
            onClick={() => setShowPreview((value) => !value)}
          >
            {showPreview ? 'Hide preview' : 'Preview'}
          </Button>
          <Button
            variant="primary"
            icon="check"
            disabled={!ctl.dirty || totalErrors > 0 || busy}
            title={firstErrorMessage}
            onClick={() => onPublish(ctl.draft)}
          >
            {busy ? 'Publishing…' : 'Publish new version'}
          </Button>
        </div>
      </div>

      {source === 'inherited' ? (
        <p className="field-note workspace-note">
          <Icon name="alert" size={14} />
          This service uses its category&apos;s form. Publishing here creates a service-level
          override; the category form stays unchanged for other services.
        </p>
      ) : null}

      {showPreview ? (
        <button
          type="button"
          className="preview-backdrop"
          aria-label="Close preview"
          onClick={() => setShowPreview(false)}
        />
      ) : null}

      <div className={`workspace-grid is-unified${showPreview ? ' show-preview' : ''}`}>
        <PagesRail
          draft={ctl.draft}
          active={active}
          onSelect={(page) => {
            setActive(page);
            setFieldId(null);
          }}
          pricingErrors={pricingErrors}
          extrasErrors={extrasErrors}
          onAddTemplate={addTemplate}
          ctl={{
            errorsByStep: ctl.errorsByStep,
            duplicateSection: duplicateStep,
            deleteSection: deleteStep,
            moveSection: ctl.moveSection,
            patchSettings: ctl.patchSettings,
          }}
        />

        <div className="workspace-editor" aria-label={active.stage === 'details' ? 'Stage 1 editor' : undefined} key={pageKey(active)}>
          {active.stage === 'details' && active.page === 'pricing' ? (
            <DetailsPageEditor
              draft={ctl.draft}
              patchBooking={ctl.patchBooking}
              errors={pricingErrors}
            />
          ) : null}
          {active.stage === 'details' && active.page === 'extras' ? (
            <ExtrasPageEditor
              draft={ctl.draft}
              patchBooking={ctl.patchBooking}
              errors={extrasErrors}
            />
          ) : null}
          {active.stage === 'scope' ? (
            <Inspector
              draft={ctl.draft}
              stepId={active.stepId}
              fieldId={fieldId}
              published={publishedVersion !== null}
              onSelectStep={selectStep}
              onSelectField={setFieldId}
              ctl={ctl}
              serviceItems={items}
            />
          ) : null}
        </div>

        <PreviewPane
          key={`${baseSchema.id}-${previewEpoch}`}
          draft={ctl.draft}
          active={active}
          pageIndex={pageIndex}
          total={pages.length}
          onGo={go}
          onStep={selectStep}
          mode={mode}
          onMode={setMode}
          selectedFieldId={fieldId}
          onSelectField={setFieldId}
          onEdit={editFromPreview}
          onClose={() => setShowPreview(false)}
          notify={notify}
          items={items}
          itemsTitle={itemsTitle}
        />
      </div>
    </section>
  );
}
