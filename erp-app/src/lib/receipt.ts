/**
 * One printable-document model for every Gabfix ticket/receipt rendered to HTML.
 *
 * The laundry ticket uses it now; L1 (booking receipts and the guest page) reuses
 * the same `ReceiptDocument → receiptHtml` path next session so both documents
 * keep one layout. Callers own the numbers — this file never derives tax or VAT.
 * Laundry deliberately passes no VAT row.
 */

export type ReceiptMeta = { label: string; value: string };

export type ReceiptLine = { label: string; detail?: string; value: string };

export type ReceiptTotal = { label: string; value: string; emphasis?: boolean };

export type ReceiptDocument = {
  /** Small line above the brand, e.g. "Laundry ticket". */
  kind: string;
  businessName: string;
  businessLine: string;
  status?: string;
  reference: string;
  issuedLabel: string;
  meta: ReceiptMeta[];
  lines: ReceiptLine[];
  totals: ReceiptTotal[];
  note?: string;
  footer: string[];
};

const escapeHtml = (value: string | number): string =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export function receiptHtml(doc: ReceiptDocument): string {
  const meta = doc.meta
    .map(
      (row) =>
        `<div><span>${escapeHtml(row.label)}</span><strong>${escapeHtml(row.value)}</strong></div>`,
    )
    .join('');

  const lines = doc.lines
    .map(
      (line) =>
        `<tr><td>${escapeHtml(line.label)}${
          line.detail ? `<small>${escapeHtml(line.detail)}</small>` : ''
        }</td><td class="amount">${escapeHtml(line.value)}</td></tr>`,
    )
    .join('');

  const totals = doc.totals
    .map(
      (row) =>
        `<div class="${row.emphasis ? 'grand' : ''}"><span>${escapeHtml(row.label)}</span><strong>${escapeHtml(
          row.value,
        )}</strong></div>`,
    )
    .join('');

  const footer = doc.footer.map((line) => `<p>${escapeHtml(line)}</p>`).join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(doc.kind)} ${escapeHtml(doc.reference)}</title>
<style>
  @page { margin: 18mm 16mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #16221A; background: #ffffff; }
  .brand { display: flex; align-items: center; gap: 12px; padding-bottom: 18px; border-bottom: 2px solid #118E45; }
  .mark { width: 44px; height: 44px; border-radius: 14px; background: #118E45; color: #ffffff; font-weight: 700; font-size: 22px; display: flex; align-items: center; justify-content: center; }
  .brand h1 { margin: 0; font-size: 20px; letter-spacing: -0.01em; }
  .brand p { margin: 2px 0 0; font-size: 12px; color: #5F6F65; }
  .status { margin-left: auto; font-size: 11px; font-weight: 700; padding: 6px 10px; border-radius: 999px; background: #E8F6EE; color: #1A5E2F; text-transform: capitalize; }
  h2 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.06em; color: #5F6F65; margin: 24px 0 8px; }
  .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 24px; }
  .meta span { display: block; font-size: 11px; color: #5F6F65; margin-bottom: 2px; }
  .meta strong { font-size: 13px; font-weight: 600; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: 8px 0; font-size: 13px; vertical-align: top; border-bottom: 1px solid #DDE5DF; }
  td small { display: block; font-size: 11px; color: #5F6F65; margin-top: 2px; }
  td.amount { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .summary { margin-top: 12px; }
  .summary div { display: flex; justify-content: space-between; padding: 6px 0; font-size: 13px; }
  .summary .grand { font-size: 15px; font-weight: 700; border-top: 1px solid #DDE5DF; margin-top: 4px; padding-top: 10px; }
  .note { margin-top: 20px; padding: 12px; border-radius: 10px; background: #FFFCE0; font-size: 12px; color: #5F6F65; }
  footer { margin-top: 28px; padding-top: 14px; border-top: 1px solid #DDE5DF; font-size: 11px; line-height: 1.6; color: #5F6F65; }
  footer p { margin: 0 0 4px; }
</style>
</head>
<body>
  <header class="brand">
    <div class="mark">G</div>
    <div>
      <h1>${escapeHtml(doc.businessName)}</h1>
      <p>${escapeHtml(doc.businessLine)}</p>
    </div>
    ${doc.status ? `<div class="status">${escapeHtml(doc.status)}</div>` : ''}
  </header>

  <h2>${escapeHtml(doc.kind)}</h2>
  <div class="meta">
    <div><span>Reference</span><strong>${escapeHtml(doc.reference)}</strong></div>
    <div><span>Issued</span><strong>${escapeHtml(doc.issuedLabel)}</strong></div>
    ${meta}
  </div>

  <h2>Items</h2>
  <table>${lines}</table>

  <div class="summary">${totals}</div>

  ${doc.note ? `<div class="note">${escapeHtml(doc.note)}</div>` : ''}

  <footer>${footer}</footer>
</body>
</html>`;
}
