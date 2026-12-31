# GabFix Booking Forms: Editor Layout Restructure

For the admin web dashboard · 30 December 2026

## Goal

When you create or edit a form, you should see all of the text you are working on without clicking into a box and scrolling sideways. The layout should read top to bottom: choose a page, choose a question, edit it, check it on the phone.

This is a layout change only. The saved form data, publishing, the client app and the backend stay as they are.

## What is wrong now

The screen is split three ways (pages, editor, phone preview), and options and items are squeezed into one row each. These are box widths in pixels, measured by loading the dashboard’s stylesheets into a test page with the sidebar collapsed. Your live screen may differ slightly.

| Box | 1366 px screen | 1920 px screen |
| --- | --- | --- |
| Editor column | 412 | 658 |
| Option label | 57 | 201 |
| Option id | 41 | 143 |
| Item name | 50 | 145 |
| Item description | 80 | 231 |
| Bullet in an Extras card | 186 | 109 |

At 1366 px an option label shows only a few letters. Extras bullets get *worse* on the bigger screen, because the cards switch to two columns, and each bullet may be up to 120 characters.

## The new layout

```
+----------------------------------------------------------------+
| Service name        Saved / Unsaved   [Preview] [Publish]      |
+-------------+--------------------------------------------------+
| 1 Details   | Step title                                       |
|  Pricing    |                                                  |
|  Extras     | v Which rooms need cleaning?      Multi-select   |
| 2 Job scope |   Question    [ full width, wraps              ] |
|  Step 1     |   Helper text [ full width, wraps              ] |
|  Step 2     |   +--------------------------------------------+ |
|             |   | Label [ full width, wraps                ] | |
| Form        |   | Price [     ]  Minutes [    ]  Quote [ ]   | |
| settings    |   +--------------------------------------------+ |
|             | > How many floors?                Counter        |
|             | > Anything we should know?        Long text      |
|             | [+ Add question]                                 |
+-------------+--------------------------------------------------+
```

- **Two columns by default.** Pages stay on the left at 220 px and the editor takes the rest, about 1,000 px on a 1366 px screen.
- **Preview on demand.** From 1600 px wide it can sit as a third column. Below that, the Preview button opens it as a panel on the right that you can close.
- **Questions open in place.** Each step lists its questions with their full text. Clicking one opens its settings underneath, so there is no jumping to another view and back.
- **One scroll.** The editor scrolls with the page, not inside its own small box.

## How each cell should behave

| Content | New behaviour |
| --- | --- |
| Question, helper text, step title, headings, notes | Full width; wraps and grows taller as you type |
| Option | A card: label on its own line, then price and minutes with visible names, the Quote tick and remove |
| Priced item | A card: name, then description, then price, minutes and maximum, each named |
| Extras | One extra per row, collapsible, showing name and price when closed; Included and Not included sit side by side when there is room |
| Bullets | Full width and wrapping; move and remove buttons stay at the right |
| Option id, step id, field id | Tucked under an Advanced line, closed by default |

Within a question, the order is: question, helper text, type and required, options or limits, show-only-when rule, then move, duplicate and delete.

## Changes by file

All paths are under `admin-web/src`.

### 1. New `components/forms/AutoTextarea.tsx`

```tsx
import { useLayoutEffect, useRef, type TextareaHTMLAttributes } from 'react';

type Props = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange'> & {
  value: string;
  onChange: (value: string) => void;
};

export function AutoTextarea({ value, onChange, onKeyDown, className = '', ...rest }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const fit = () => {
    const el = ref.current;
    if (!el || !el.offsetParent) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
  };
  useLayoutEffect(fit, [value]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let width = 0;
    const observer = new ResizeObserver(() => {
      if (el.offsetWidth === width) return;
      width = el.offsetWidth;
      fit();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <textarea
      {...rest}
      ref={ref}
      rows={1}
      className={`textarea auto-text ${className}`}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/[\r\n]+/g, ' '))}
      onKeyDown={(e) => {
        onKeyDown?.(e);
        if (e.key === 'Enter') e.preventDefault();
      }}
    />
  );
}
```

It keeps values as single lines, so nothing changes in what the client app receives. Keep the existing `maxLength` and `id` on every box you swap. The preview uses those ids to focus the right one.

### 2. `components/forms/Inspector.tsx`

- Always render the step title and question list. Render `FieldInspector` directly under the selected row instead of replacing the whole panel.
- Remove the “Step settings” back button and the repeated field heading. Clicking an open row closes it.
- When a question is selected, including from the phone preview, scroll it into view with `block: 'nearest'`.
- Replace `option-row` markup with the option and item cards. Use `AutoTextarea` for question, helper, placeholder, option label, item name and item description.
- Put the ids inside `<details><summary>Advanced</summary>…</details>`.
- Likely bug, found by reading the code: typing in **Field id** on an unpublished form can close the question, because the selection still holds the old id. After `ctl.patchFieldId`, also call `onSelectField` with the cleaned id.

### 3. Other form components

- `DefaultableField.tsx` and `BulletListEditor.tsx`: use `AutoTextarea`. In the bullet editor, the existing Enter and Backspace handlers still work. For bullets, change the ref type to `HTMLTextAreaElement` and forward the ref through `AutoTextarea`.
- `ExtrasPageEditor.tsx`: wrap each extra in a collapsible card and use `AutoTextarea` for heading, intro, footnote, name and description.
- `PagesRail.tsx`: put Form settings in a closed `<details>` so the step list stays in view.
- `FormWorkspace.tsx`: add a `showPreview` state (on from 1600 px, off below), a Preview button beside Publish, and the class `show-preview` on the grid. Hide the preview with CSS rather than removing it, so test answers are kept.

### 4. `styles/forms.css`

Replace the current `.workspace-grid.is-unified` rules, including the `.is-collapsed` and 1279 px versions, with the block below. Delete the old `.option-row` rules in `styles.css` once nothing else uses them.

```css
.workspace-grid.is-unified { grid-template-columns: 220px minmax(0, 1fr); }
.workspace-grid.is-unified .workspace-preview { display: none; }
.workspace-grid.is-unified.show-preview .workspace-preview {
  display: grid; position: fixed; z-index: 30;
  top: var(--topbar); right: 0; bottom: 0; width: min(420px, 100%);
  padding: 16px; overflow: auto; background: var(--surface);
  border-left: 1px solid var(--border);
}
@media (min-width: 1600px) {
  .workspace-grid.is-unified.show-preview {
    grid-template-columns: 220px minmax(0, 1fr) 400px;
  }
  .workspace-grid.is-unified.show-preview .workspace-preview {
    position: sticky; top: calc(var(--topbar) + 16px);
    width: auto; padding: 0; border: 0; background: none;
  }
}
.workspace-editor { container-type: inline-size; }
.workspace-editor .workspace-inspector { position: static; max-height: none; overflow: visible; }
.workspace-editor .editor-cards { grid-template-columns: minmax(0, 1fr); }
.textarea.auto-text {
  min-height: var(--control); padding-block: 9px;
  resize: none; overflow: hidden; line-height: 1.4;
}
.option-card {
  display: grid; gap: 8px; width: 100%; padding: 12px;
  border: 1px solid var(--border); border-radius: 12px;
}
.option-meta { display: flex; flex-wrap: wrap; gap: 12px; align-items: end; }
.option-meta label { display: grid; gap: 4px; font-size: 12px; }
.option-meta input[type='number'] { width: 140px; }
@container (min-width: 800px) {
  .extra-lists { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
}
```

The code above is a starting point and has not been run in your app.

## Order of work

1. Grid and preview button. This alone gives the editor far more room.
2. `AutoTextarea`, then option and item cards.
3. Questions opening in place.
4. Extras, bullets and Advanced sections.

## Done when

- At 1366 px and 1920 px, every question, label, description and bullet is fully readable without sideways scrolling.
- Long option labels wrap, and their price and minutes stay beside their names.
- Clicking a question in the preview opens that question in the editor.
- Adding, duplicating, moving, deleting, Discard and Publish work as before.
- A form published without edits to its content reaches the client app unchanged.
- `npm run typecheck` and `npm run build` pass. Run the booking forms test in `tests/admin-smoke.spec.ts` before and after, and update its selectors if the layout changes break them.
