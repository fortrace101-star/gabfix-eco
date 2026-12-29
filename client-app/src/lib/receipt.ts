import { addOns as addOnCatalogue } from '@/config/add-ons';
import type { ServerReceipt } from '@/lib/api/bookings';
import { paymentMethodLabel } from '@/lib/booking-policy';
import { scopeRows } from '@/lib/booking-scope';
import { addOnPrice, customExtra, itemLines, price } from '@/lib/pricing';
import { GABFIX_LOGO_DATA_URI } from '@/lib/gabfix-logo';
import type { SavedBooking } from '@/store/bookings';
import { ugx } from '@/utils/format';

/**
 * The name an extra was offered under: the frozen remote definition first, then the
 * bundled catalogue, then a readable form of the id.
 */
const addOnName = (id: string): string =>
  customExtra(id)?.name ||
  addOnCatalogue.find((item) => item.id === id)?.name ||
  id.replace(/[_-]+/g, ' ').replace(/^./, (char) => char.toUpperCase());

/**
 * One line per extra the customer kept, priced from the catalogue the booking was placed
 * with. If a frozen id can no longer be priced the single total line is used instead, so
 * the lines always add up to the total the customer was charged.
 */
const frozenExtraLines = (
  source: NonNullable<SavedBooking['rebook']>,
  extrasTotal: number,
): ReceiptLine[] => {
  if (extrasTotal <= 0) return [];
  const priced = (source.addOns ?? [])
    .map((id) => ({ label: addOnName(id), amount: addOnPrice(id) }))
    .filter((line) => line.amount > 0);
  const sum = priced.reduce((total, line) => total + line.amount, 0);
  return sum === extrasTotal
    ? priced.map((line) => ({ label: line.label, value: ugx(line.amount) }))
    : [{ label: 'Extras', value: ugx(extrasTotal) }];
};

const parseISODate = (iso: string): Date => {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(year, month - 1, day);
};

/** "6 Oct 2026" for a booking date, or a placeholder while the date is unconfirmed. */

export const receiptDateLabel = (iso?: string): string =>
  iso
    ? parseISODate(iso).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : 'Date to confirm';

export const receiptIssuedLabel = (iso: string): string =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** Support email and WhatsApp used on the printable document and in the contact href. */

export const receiptContact = (): { email: string; whatsapp: string } => {
  return {
    email: 'gabfixuganda@gmail.com',
    whatsapp: 'https://wa.me/256752777773',
  };
}

const paymentKind = (plan?: string): string => {
  if (plan === 'full_now') return 'Full payment';
  if (plan === 'deposit') return 'Deposit';
  if (plan === 'after_service') return 'Payment after service';
  return 'Payment';
};

export type ReceiptLine = { label: string; value: string };

/** Chosen room/item rows for the Job details section of the receipt. */
const jobDetailItemRows = (booking?: SavedBooking): ReceiptLine[] => {
  if (!booking) return [];
  const lines =
    booking.itemLines && booking.itemLines.length > 0
      ? booking.itemLines
      : booking.rebook
        ? itemLines(booking.rebook).map((line) => ({ name: line.name, quantity: line.quantity }))
        : [];
  return lines
    .filter((line) => line.quantity > 0)
    .map((line) => ({ label: line.name, value: `× ${line.quantity}` }));
};

export type ReceiptModel = {
  id: string;
  status: BookingStatusLabel;
  issued: string;
  serviceDate: string;
  address: string;
  /** Job-details snapshot captured when the booking was placed. */
  jobDetails: ReceiptLine[];
  lines: ReceiptLine[];
  total: number;
  paid: number;
  balance: number;
  method: string;
  paymentKind: string;
  lateFee?: number;
  refundAmount?: number;
  tip?: number;
};

export type BookingStatusLabel = 'Confirmed' | 'Completed' | 'Cancelled';

export const receiptStatusLabel = (booking: SavedBooking): BookingStatusLabel => {
  if (booking.status === 'cancelled') return 'Cancelled';
  if (booking.status === 'completed') return 'Completed';
  return 'Confirmed';
};

/**
 * The single receipt model behind both the P19 screen and its PDF, so the printed
 * document always matches the itemised charges on screen.
 */
export function receiptModel(booking: SavedBooking): ReceiptModel {
  const source = booking.rebook;
  const quote = source ? price(source) : null;
  const total = quote?.total ?? booking.total;
  // Size-based fixed pricing: one line per picked item, using the frozen item
  // names and prices the booking was made with.
  const pickedItems = source ? itemLines(source) : [];
  const itemBased = (source?.pricing?.items?.length ?? 0) > 0;
  // For fixed-price bookings, add-ons are folded into the base, so they are not
  // shown as separate lines (they are already included in the service price).
  // Item-based fixed bookings charge add-ons separately, so they keep their lines.
  const extraLines =
    quote && source && (source.pricing?.mode !== 'fixed' || itemBased)
      ? frozenExtraLines(source, quote.addOns)
      : [];
  const promoLines = quote
    ? quote.promoDiscount > 0
      ? [
          {
            label: `Promo${source?.promoCode ? ` (${source.promoCode})` : ''}`,
            value: `−${ugx(quote.promoDiscount)}`,
          },
        ]
      : []
    : [];
  const lines: ReceiptLine[] = quote
    ? itemBased
      ? [
          ...pickedItems.map((line) => ({
            label: `${line.name} (× ${line.quantity})`,
            value: ugx(line.amount),
          })),
          ...extraLines,
          ...promoLines,
        ]
      : [
          {
            label: `${booking.serviceName} (${booking.hours} h × ${booking.cleaners} cleaner${
              booking.cleaners === 1 ? '' : 's'
            })`,
            value: ugx(quote.base),
          },
          ...(quote.materials > 0 ? [{ label: 'Materials', value: ugx(quote.materials) }] : []),
          ...extraLines,
          ...(quote.frequencyDiscount > 0
            ? [{ label: 'Frequency discount', value: `−${ugx(quote.frequencyDiscount)}` }]
            : []),
          ...promoLines,
        ]
    : [{ label: booking.serviceName, value: ugx(booking.total) }];
  return {
    id: booking.id,
    status: receiptStatusLabel(booking),
    issued: receiptIssuedLabel(booking.createdAtISO),
    serviceDate: receiptDateLabel(booking.dateISO),
    address: [booking.area, booking.street].filter(Boolean).join(', ') || 'To confirm',
    jobDetails: [
      ...scopeRows(booking.scope).map((row) => ({ label: row.label, value: row.display })),
      ...jobDetailItemRows(booking),
    ],
    lines,
    total,
    paid: booking.paid,
    balance: booking.balance,
    method: paymentMethodLabel(booking.paymentMethod),
    paymentKind: paymentKind(booking.paymentPlan),
    lateFee: booking.lateFee,
    refundAmount: booking.refundAmount,
    tip: booking.tip?.amount,
  };
}

const escapeHtml = (value: string | number): string =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** Self-contained printable receipt. Inline CSS keeps it intact in a PDF renderer. */

export function receiptHtml(booking: SavedBooking, model?: ReceiptModel): string {
  const receipt = model ?? receiptModel(booking);
  const rows = receipt.lines
    .map(
      (line) =>
        `<tr><td>${escapeHtml(line.label)}</td><td class="amount">${escapeHtml(line.value)}</td></tr>`,
    )
    .join('');
  const contact = receiptContact();
  const payments =
    receipt.paid > 0
      ? `<div class="payment">
           <div>
             <strong>${escapeHtml(receipt.paymentKind)}</strong>
             <span>${escapeHtml(receipt.method)} · ${escapeHtml(receipt.issued)}</span>
             <span>Reference ${escapeHtml(receipt.id)}</span>
           </div>
           <strong>${escapeHtml(ugx(receipt.paid))}</strong>
         </div>`
      : '<p class="muted">No payment has been collected for this booking yet.</p>';
  const adjustments = [
    receipt.lateFee ? `<tr><td>Late cancellation fee</td><td class="amount">${escapeHtml(ugx(receipt.lateFee))}</td></tr>` : '',
    receipt.refundAmount
      ? `<tr><td>Refunded</td><td class="amount credit">−${escapeHtml(ugx(receipt.refundAmount))}</td></tr>`
      : '',
  ].join('');
  const tip = receipt.tip
    ? `<tr><td>Digital tip</td><td class="amount">${escapeHtml(ugx(receipt.tip))}</td></tr>`
    : '';
  const jobDetails =
    receipt.jobDetails.length > 0
      ? `<h2>Job details</h2>
  <table>${receipt.jobDetails
    .map(
      (row) =>
        `<tr><td>${escapeHtml(row.label)}</td><td class="amount">${escapeHtml(row.value)}</td></tr>`,
    )
    .join('')}</table>`
      : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Gabfix receipt ${escapeHtml(receipt.id)}</title>
<style>
  @page { margin: 18mm 16mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #16221A; background: #ffffff; }
  .brand { display: flex; align-items: center; gap: 12px; padding-bottom: 18px; border-bottom: 2px solid #118E45; }
  .mark { width: 44px; height: 44px; object-fit: contain; display: block; flex: none; }
  .contact { font-size: 11px; color: #5F6F65; line-height: 1.5; margin: 4px 0 0; }
  .terms { margin-top: 20px; padding: 12px; border-radius: 10px; background: #F7F9F7; font-size: 11px; color: #5F6F65; line-height: 1.6; }
  .terms h3 { font-size: 12px; color: #16221A; margin: 0 0 6px; text-transform: none; letter-spacing: 0; }
  .terms ol { margin: 6px 0 0 18px; padding: 0; }
  .terms li { margin-bottom: 4px; }
  .sign { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; margin-top: 24px; font-size: 11px; color: #5F6F65; }
  .sign div { border-top: 1px solid #C9D6CD; padding-top: 6px; }
  .brand h1 { margin: 0; font-size: 20px; letter-spacing: -0.01em; }
  .brand p { margin: 2px 0 0; font-size: 12px; color: #5F6F65; }
  .status { margin-left: auto; font-size: 11px; font-weight: 700; padding: 6px 10px; border-radius: 999px; background: #E8F6EE; color: #1A5E2F; }
  h2 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.06em; color: #5F6F65; margin: 24px 0 8px; }
  .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 24px; }
  .meta span { display: block; font-size: 11px; color: #5F6F65; margin-bottom: 2px; }
  .meta strong { font-size: 13px; font-weight: 600; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: 8px 0; font-size: 13px; vertical-align: top; border-bottom: 1px solid #DDE5DF; }
  td.amount { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .credit { color: #1A5E2F; }
  .total { display: flex; justify-content: space-between; font-size: 15px; font-weight: 700; padding-top: 10px; }
  .payment { display: flex; justify-content: space-between; gap: 16px; padding: 12px 0; border-bottom: 1px solid #DDE5DF; font-size: 13px; }
  .payment span { display: block; font-size: 11px; color: #5F6F65; margin-top: 3px; }
  .summary div { display: flex; justify-content: space-between; padding: 6px 0; font-size: 13px; }
  .summary .grand { font-size: 15px; font-weight: 700; border-top: 1px solid #DDE5DF; margin-top: 4px; padding-top: 10px; }
  .muted { font-size: 13px; color: #5F6F65; }
  footer { margin-top: 28px; padding-top: 14px; border-top: 1px solid #DDE5DF; font-size: 11px; line-height: 1.6; color: #5F6F65; }
</style>
</head>
<body>
  <header class="brand">
    <img class="mark" src="${GABFIX_LOGO_DATA_URI}" alt="Gabfix Home Solutions logo" />
    <div>
      <h1>Gabfix Home Solutions</h1>
      <p>Receipt for home cleaning</p>
    </div>
    <div class="status">${escapeHtml(receipt.status)}</div>
  </header>
  <h2>Receipt</h2>
  <div class="meta">
    <div><span>Receipt</span><strong>${escapeHtml(receipt.id)}</strong></div>
    <div><span>Issued</span><strong>${escapeHtml(receipt.issued)}</strong></div>
    <div><span>Service date</span><strong>${escapeHtml(receipt.serviceDate)}</strong></div>
    <div><span>Address</span><strong>${escapeHtml(receipt.address)}</strong></div>
  </div>
  ${jobDetails}
  <h2>Charges</h2>
  <table>${rows}</table>
  <div class="total"><span>Total</span><span>${escapeHtml(ugx(receipt.total))}</span></div>
  <h2>Payments</h2>
  ${payments}
  ${adjustments ? `<table>${adjustments}</table>` : ''}
  ${tip ? `<table>${tip}</table>` : ''}
  <div class="summary">
    <div><span>Total paid</span><strong>${escapeHtml(ugx(receipt.paid))}</strong></div>
    <div class="grand"><span>${receipt.balance > 0 ? 'Outstanding' : 'Outstanding balance'}</span><span>${escapeHtml(ugx(receipt.balance))}</span></div>
  </div>
  <div class="contact">0793195401 · ${escapeHtml(contact.email)} · WhatsApp 0752777773</div>

  <h2>Payment instructions</h2>
  <p class="muted">Pay the company directly. Do not pay company staff directly.</p>
  <div class="meta">
    <div><span>Payable to</span><strong>Gabfix Home Solutions</strong></div>
    <div><span>Methods</span><strong>Cash, mobile money, cheque, bank transfer</strong></div>
  </div>

  <h2>Payment terms</h2>
  <p class="muted">We require 70% of the payment before starting work and 30% immediately after service completion. We do not offer services on credit. Late payments may attract penalties.</p>

  <div class="terms">
    <h3>Terms &amp; conditions</h3>
    <ol>
      <li>Scope of work: services are provided as per the agreed quotation or invoice. Any additional work requested attracts extra charges.</li>
      <li>Access to premises: the client must provide access for the agreed service time. Delays may result in reduced service time or additional charges.</li>
      <li>Utilities: the client shall ensure availability of water and electricity. Interruption may affect service delivery.</li>
      <li>Payment terms: deposit of 70% before service starts; balance of 30% upon completion. Corporate payments as per invoice terms. Late payments may attract penalties of 18% per day.</li>
      <li>Cancellation policy: cancellations must be made at least 48 hours in advance. Cancellation charges may include 5% of the deposit.</li>
      <li>Client responsibilities: secure valuables and fragile items, inform Gabfix of delicate surfaces or special instructions, and provide a safe working environment.</li>
      <li>Damages and liability: Gabfix exercises reasonable care. Damage must be reported within 24 hours. Gabfix is not liable for pre-existing damage, normal wear and tear, or unstable items.</li>
      <li>Service limitations: some stains, marks, odours, infestations, or other damage may not be fully removable despite best effort.</li>
      <li>Satisfaction guarantee: complaints must be reported within 24 hours after service completion.</li>
      <li>Right to refuse service: Gabfix may suspend or stop work if the working environment is unsafe or terms are violated.</li>
      <li>Confidentiality: client information is treated as confidential, except where disclosure is required by law.</li>
      <li>Photo and video consent: before-and-after photos or videos may be taken for documentation and quality control. By proceeding, the client consents.</li>
      <li>Acceptance: by signing, the client confirms acceptance of these terms and conditions.</li>
    </ol>
  </div>

  <div class="sign">
    <div>Client name / signature / date</div>
    <div>For Gabfix Home Solutions: authorised signature / company stamp / date</div>
  </div>

  <footer>
    This receipt reflects booking ${escapeHtml(receipt.id)} as recorded on the customer's account.
    Questions? Contact Gabfix support at ${escapeHtml(contact.email)} or on WhatsApp at ${escapeHtml(contact.whatsapp)}.
  </footer>
</body>
</html>`;
}

/**
 * The same receipt model, built from the desk's ledger. The screen prefers this
 * when the API answers, so the customer's receipt and the one support sees agree.
 */
export function receiptModelFromServer(
  receipt: ServerReceipt,
  booking?: SavedBooking,
): ReceiptModel {
  const lines: ReceiptLine[] = receipt.lines.map((line) => ({
    label: line.quantity > 1 ? `${line.label} (× ${line.quantity})` : line.label,
    value: ugx(line.amount),
  }));
  const itemisedTotal = receipt.subtotal - receipt.promoDiscount;
  const itemised = receipt.lines.length > 0;
  if (!itemised) {
    // A booking the desk did not itemise still shows one line that ties to its total.
    lines.push({ label: 'Booking total', value: ugx(receipt.total) });
  } else {
    if (receipt.promoDiscount > 0) {
      lines.push({
        label: receipt.promoCode ? `Promo (${receipt.promoCode})` : 'Promo',
        value: `−${ugx(receipt.promoDiscount)}`,
      });
    }
    // Anything charged outside the itemised lines (a manual adjustment) still has
    // to tie to the total the customer owes.
    if (receipt.total !== itemisedTotal) {
      lines.push({ label: 'Adjustments', value: ugx(receipt.total - itemisedTotal) });
    }
  }
  const status: BookingStatusLabel =
    receipt.status === 'cancelled'
      ? 'Cancelled'
      : receipt.status === 'completed'
        ? 'Completed'
        : 'Confirmed';
  const lastPayment = receipt.payments.at(-1);
  const kind =
    lastPayment?.kind === 'deposit'
      ? 'Deposit'
      : lastPayment?.kind === 'balance'
        ? 'Balance payment'
        : booking?.paymentPlan
          ? paymentKind(booking.paymentPlan)
          : 'Payment';
  return {
    id: receipt.reference || booking?.id || receipt.id,
    status,
    issued: receiptIssuedLabel(receipt.issuedAt),
    serviceDate: receiptDateLabel(receipt.serviceDate?.slice(0, 10)),
    address: receipt.address || 'To confirm',
    jobDetails: booking
      ? [
          ...scopeRows(booking.scope).map((row) => ({ label: row.label, value: row.display })),
          ...jobDetailItemRows(booking),
        ]
      : [],
    lines,
    total: receipt.total,
    paid: receipt.paid,
    balance: receipt.balance,
    method: paymentMethodLabel(receipt.paymentMethod ?? undefined),
    paymentKind: kind,
    lateFee: booking?.lateFee,
    refundAmount: booking?.refundAmount,
    tip: booking?.tip?.amount,
  };
}
