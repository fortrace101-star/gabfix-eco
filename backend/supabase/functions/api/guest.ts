// L1 / D15 — the public guest surface for a staff-made booking.
//
// A guest link is a 32-byte token. Only its hash is stored; this module reads the
// booking with the service role after the token is verified, and builds a payload
// with the fields D15 allows: service, visit window, address **area** (never the
// street), crew first names, stage, receipt/payment state and the one-time
// feedback. No phone numbers, no full address, no write actions other than
// feedback.
//
// The receipt block uses the same `ReceiptDocument` shape as `erp-app/src/lib/receipt.ts`
// (`kind → meta → lines → totals → footer`) and the same inline-CSS layout, so the
// guest page, the client app receipt and the laundry ticket stay visually one
// document family.

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

import { GABFIX_LOGO_DATA_URI } from './gabfix-logo.ts';

export type GuestState = 'active' | 'used' | 'expired';

export type GuestLink = {
  bookingId: string;
  state: GuestState;
  expiresAt: string | null;
  feedbackSubmittedAt: string | null;
};

export type GuestReceiptLine = { label: string; quantity: number; amount: number };

export type GuestPayload = {
  state: GuestState;
  expiresAt: string | null;
  booking: {
    reference: string;
    issuedAt: string;
    status: string;
    statusLabel: string;
    customerFirstName: string;
    serviceNames: string[];
    area: string;
    windowLabel: string;
    crew: string[];
    receipt: {
      lines: GuestReceiptLine[];
      subtotal: number;
      promoCode: string | null;
      promoDiscount: number;
      total: number;
      paid: number;
      balance: number;
      paymentStatus: 'unpaid' | 'part paid' | 'paid';
      payments: { amount: number; method: string; paidAt: string | null; kind: string | null }[];
    };
    feedback: { rating: number; comment: string | null; submittedAt: string } | null;
  } | null;
};

const STATUS_LABELS: Record<string, string> = {
  requested: 'Request received',
  awaiting_confirmation: 'Awaiting confirmation',
  confirmed: 'Confirmed',
  scheduled: 'Scheduled',
  on_the_way: 'Technician on the way',
  in_progress: 'In progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

const PAYMENT_METHODS: Record<string, string> = {
  cash: 'Cash',
  mtn_momo: 'MTN MoMo',
  airtel_money: 'Airtel Money',
  visa: 'Visa card',
  app: 'Mobile money',
};

const round = (value: unknown) => Math.round(Number(value ?? 0));

export const ugx = (value: number) => `UGX ${new Intl.NumberFormat('en-UG').format(round(value))}`;

const firstName = (value: string | null | undefined): string =>
  (value ?? '').trim().split(/\s+/)[0] ?? '';

const dateLabel = (iso: string | null | undefined): string => {
  if (!iso) return 'Date to confirm';
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Africa/Kampala',
  }).format(new Date(iso));
};

const timeLabel = (iso: string | null | undefined): string => {
  if (!iso) return '';
  return new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Africa/Kampala',
  }).format(new Date(iso));
};

const paymentMethodLabel = (method: string | null): string =>
  method ? PAYMENT_METHODS[method] ?? method.replace(/_/g, ' ') : 'Not recorded';

/** Resolves a token without leaking whether it ever existed. */
export async function resolveGuestToken(
  db: SupabaseClient,
  token: string,
): Promise<{ link: GuestLink | null; error?: string }> {
  const { data, error } = await db.rpc('guest_link_lookup', { p_token: token });
  if (error) return { link: null, error: error.message };
  if (!data) return { link: null };
  const row = data as {
    bookingId: string;
    state: GuestState;
    expiresAt?: string | null;
    feedbackSubmittedAt?: string | null;
  };
  return {
    link: {
      bookingId: row.bookingId,
      state: row.state,
      expiresAt: row.expiresAt ?? null,
      feedbackSubmittedAt: row.feedbackSubmittedAt ?? null,
    },
  };
}

type BookingRow = {
  id: string;
  reference: string;
  created_at: string;
  status: string;
  scheduled_start: string;
  scheduled_end: string;
  total_price: number | string | null;
  promo_code: string | null;
  promo_discount: number | string | null;
  customer_name: string | null;
  addresses: { area: string | null } | null;
  booking_items:
    | {
        quantity: number | null;
        price: number | string | null;
        option_name?: string | null;
        services: { name: string } | null;
      }[]
    | null;
  job_assignments:
    | {
        status: string;
        technician_profiles:
          | { display_name: string | null; profiles: { full_name: string | null } | null }
          | null;
      }[]
    | null;
};

/**
 * Builds the D15 payload. `state === 'expired'` deliberately carries no booking:
 * after 30 days the page must not show any details any more.
 */
export async function loadGuestPayload(
  db: SupabaseClient,
  link: GuestLink,
): Promise<GuestPayload> {
  if (link.state === 'expired') {
    return { state: 'expired', expiresAt: link.expiresAt, booking: null };
  }

  const { data: booking, error } = await db
    .from('bookings')
    .select(
      'id, reference, created_at, status, scheduled_start, scheduled_end, total_price, promo_code, promo_discount, customer_name, addresses(area), booking_items(quantity, price, option_name, services(name)), job_assignments(status, technician_profiles(display_name, profiles(full_name)))',
    )
    .eq('id', link.bookingId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!booking) return { state: 'expired', expiresAt: link.expiresAt, booking: null };
  const bookingRow = booking as unknown as BookingRow;

  const [{ data: paymentRows }, { data: feedback }] = await Promise.all([
    db
      .from('payments')
      .select('amount, method, provider, paid_at, kind')
      .eq('booking_id', bookingRow.id)
      .eq('status', 'paid')
      .order('paid_at', { ascending: true }),
    db
      .from('booking_feedback')
      .select('rating, comment, created_at')
      .eq('booking_id', bookingRow.id)
      .maybeSingle(),
  ]);

  const lines: GuestReceiptLine[] = (bookingRow.booking_items ?? []).map((row) => {
    const quantity = Number(row.quantity ?? 1);
    const unit = round(row.price);
    return {
      // An item line shows the saved item name; an older line shows the service name.
      label: row.option_name ?? row.services?.name ?? 'Cleaning service',
      quantity,
      amount: Math.round(unit * quantity),
    };
  });
  const subtotal = lines.reduce((sum, line) => sum + line.amount, 0);
  const promoDiscount = round(bookingRow.promo_discount);
  const total = round(bookingRow.total_price);
  const payments = (paymentRows ?? []).map((row: {
    amount: number | string;
    method: string;
    provider: string | null;
    paid_at: string | null;
    kind: string | null;
  }) => ({
    amount: round(row.amount),
    method: paymentMethodLabel(row.provider ?? row.method),
    paidAt: row.paid_at,
    kind: row.kind,
  }));
  const paid = payments.reduce((sum, payment) => sum + payment.amount, 0);
  const balance = Math.max(0, total - paid);

  const crew = (bookingRow.job_assignments ?? [])
    .filter((assignment) => assignment.status !== 'removed')
    .map((assignment) => {
      const technician = assignment.technician_profiles;
      return firstName(technician?.display_name ?? technician?.profiles?.full_name);
    })
    .filter(Boolean);

  const start = bookingRow.scheduled_start;
  const end = bookingRow.scheduled_end;
  const windowLabel = `${dateLabel(start)}, ${timeLabel(start)}–${timeLabel(end)}`;

  return {
    state: link.state,
    expiresAt: link.expiresAt,
    booking: {
      reference: bookingRow.reference,
      issuedAt: bookingRow.created_at,
      status: bookingRow.status,
      statusLabel: STATUS_LABELS[bookingRow.status] ?? bookingRow.status,
      customerFirstName: firstName(bookingRow.customer_name) || 'there',
      serviceNames: lines.map((line) => line.label),
      area: bookingRow.addresses?.area ?? 'Kampala',
      windowLabel,
      crew,
      receipt: {
        lines,
        subtotal,
        promoCode: bookingRow.promo_code,
        promoDiscount,
        total,
        paid,
        balance,
        paymentStatus: balance === 0 && total > 0 ? 'paid' : paid > 0 ? 'part paid' : 'unpaid',
        payments,
      },
      feedback: feedback
        ? {
            rating: Number((feedback as { rating: number }).rating),
            comment: (feedback as { comment: string | null }).comment,
            submittedAt: (feedback as { created_at: string }).created_at,
          }
        : null,
    },
  };
}

const escapeHtml = (value: string | number): string =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const stars = (rating: number): string =>
  Array.from({ length: 5 }, (_, index) => (index < rating ? '★' : '☆')).join('');

function receiptSection(payload: GuestPayload, supportEmail: string): string {
  const booking = payload.booking;
  if (!booking) return '';
  const receipt = booking.receipt;
  // Charges follow the client receipt: item lines, then promo and adjustments, then
  // the total, so the column always adds up to the amount the guest owes.
  const chargeRows: string[] = receipt.lines.map(
    (line) =>
      `<tr><td>${escapeHtml(line.label)}${
        line.quantity > 1 ? `<small>× ${escapeHtml(line.quantity)}</small>` : ''
      }</td><td class="amount">${escapeHtml(ugx(line.amount))}</td></tr>`,
  );
  const itemisedTotal = receipt.subtotal - receipt.promoDiscount;
  if (receipt.lines.length > 0) {
    if (receipt.promoDiscount > 0) {
      chargeRows.push(
        `<tr><td>Promo${receipt.promoCode ? ` (${escapeHtml(receipt.promoCode)})` : ''}</td><td class="amount credit">−${escapeHtml(
          ugx(receipt.promoDiscount),
        )}</td></tr>`,
      );
    }
    if (receipt.total !== itemisedTotal) {
      const adjustment = receipt.total - itemisedTotal;
      chargeRows.push(
        `<tr><td>Adjustments</td><td class="amount">${
          adjustment < 0 ? '−' : ''
        }${escapeHtml(ugx(Math.abs(adjustment)))}</td></tr>`,
      );
    }
  }
  const lines =
    chargeRows.join('') ||
    `<tr><td>Booking total</td><td class="amount">${escapeHtml(ugx(receipt.total))}</td></tr>`;

  const payments = receipt.payments.length
    ? receipt.payments
        .map(
          (payment) =>
            `<div class="payment"><div><strong>${escapeHtml(
              payment.kind === 'deposit' ? 'Deposit' : payment.kind === 'balance' ? 'Balance payment' : 'Payment',
            )}</strong><span>${escapeHtml(payment.method)}${
              payment.paidAt ? ` · ${escapeHtml(dateLabel(payment.paidAt))}` : ''
            }</span><span>Reference ${escapeHtml(booking.reference)}</span></div><strong>${escapeHtml(
              ugx(payment.amount),
            )}</strong></div>`,
        )
        .join('')
    : '<p class="muted">No payment has been collected for this booking yet.</p>';

  return `<section class="doc">
  <header class="brand">
    <img class="mark" src="${GABFIX_LOGO_DATA_URI}" alt="Gabfix Home Solutions logo" />
    <div><h1>Gabfix Home Solutions</h1><p>Receipt for home cleaning</p></div>
    <div class="status">${escapeHtml(booking.statusLabel)}</div>
  </header>

  <h2>Receipt</h2>
  <div class="meta">
    <div><span>Reference</span><strong>${escapeHtml(booking.reference)}</strong></div>
    <div><span>Issued</span><strong>${escapeHtml(dateLabel(booking.issuedAt))}</strong></div>
    <div><span>Service window</span><strong>${escapeHtml(booking.windowLabel)}</strong></div>
    <div><span>Customer</span><strong>${escapeHtml(booking.customerFirstName)}</strong></div>
    <div><span>Area</span><strong>${escapeHtml(booking.area)}</strong></div>
    ${
      booking.crew.length
        ? `<div><span>Your crew</span><strong>${escapeHtml(booking.crew.join(', '))}</strong></div>`
        : ''
    }
    <div><span>Payment</span><strong>${escapeHtml(receipt.paymentStatus)}</strong></div>
  </div>

  <h2>Charges</h2>
  <table>${lines}</table>
  <div class="summary">
    <div class="grand"><span>Total</span><strong>${escapeHtml(ugx(receipt.total))}</strong></div>
  </div>

  <h2>Payments</h2>
  ${payments}
  <div class="summary">
    <div><span>Total paid</span><strong>${escapeHtml(ugx(receipt.paid))}</strong></div>
    <div class="grand"><span>Outstanding</span><strong>${escapeHtml(ugx(receipt.balance))}</strong></div>
  </div>

  <div class="contact">[Company address] · [Company phone] · ${escapeHtml(supportEmail)}</div>

  <h2>Payment instructions</h2>
  <p class="muted">Pay the company directly. Do not pay company staff directly.</p>
  <div class="meta">
    <div><span>Bank</span><strong>[Bank name] · [Account number]</strong></div>
    <div><span>Mobile money</span><strong>[Mobile money number]</strong></div>
    <div><span>Payable to</span><strong>[Company name]</strong></div>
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
    This receipt reflects booking ${escapeHtml(booking.reference)} as recorded on the Gabfix desk.
    Questions? Contact Gabfix support at <a href="mailto:${escapeHtml(supportEmail)}">${escapeHtml(supportEmail)}</a>.
  </footer>
</section>`;
}

function feedbackSection(payload: GuestPayload, feedbackPath: string): string {
  const booking = payload.booking;
  if (!booking) return '';
  const open = booking.status === 'completed' && !booking.feedback && payload.state === 'active';

  if (booking.feedback) {
    return `<section class="card" id="feedback">
  <h2>Your feedback</h2>
  <p class="stars" aria-label="${escapeHtml(booking.feedback.rating)} out of 5">${escapeHtml(
      stars(booking.feedback.rating),
    )}</p>
  ${booking.feedback.comment ? `<p class="comment">${escapeHtml(booking.feedback.comment)}</p>` : ''}
  <p class="muted">Thanks, your feedback is received.</p>
</section>`;
  }

  if (booking.status !== 'completed') {
    return `<section class="card" id="feedback">
  <h2>Feedback</h2>
  <p class="muted">Feedback opens once your visit is complete.</p>
</section>`;
  }

  if (!open) return '';

  return `<section class="card" id="feedback">
  <h2>How did we do?</h2>
  <form id="feedback-form" novalidate>
    <fieldset>
      <legend>Your rating</legend>
      <div class="star-input">
        ${[1, 2, 3, 4, 5]
          .map(
            (value) =>
              `<label><input type="radio" name="rating" value="${value}" required /><span aria-hidden="true">★</span><span class="sr">${value} star${
                value === 1 ? '' : 's'
              }</span></label>`,
          )
          .join('')}
      </div>
    </fieldset>
    <label class="field"><span>Comment (optional)</span>
      <textarea name="comment" rows="3" maxlength="2000" placeholder="Anything we should know?"></textarea>
    </label>
    <p class="error" id="feedback-error" role="alert" hidden></p>
    <button type="submit" class="primary">Send feedback</button>
    <p class="muted">One rating per booking. It goes to our customer relations team, separate from your technician rating.</p>
  </form>
  <p class="thanks" id="feedback-thanks" hidden>Thanks, your feedback is received.</p>
</section>
<script>
(function () {
  var form = document.getElementById('feedback-form');
  if (!form) return;
  var error = document.getElementById('feedback-error');
  var thanks = document.getElementById('feedback-thanks');
  var button = form.querySelector('button[type=submit]');
  var stars = [].slice.call(form.querySelectorAll('.star-input label'));
  form.addEventListener('change', function () {
    var checked = form.querySelector('input[name=rating]:checked');
    var value = checked ? Number(checked.value) : 0;
    stars.forEach(function (label, index) {
      label.classList.toggle('on', index < value);
    });
  });
  form.addEventListener('submit', function (event) {
    event.preventDefault();
    var checked = form.querySelector('input[name=rating]:checked');
    if (!checked) {
      error.textContent = 'Choose a rating from 1 to 5.';
      error.hidden = false;
      return;
    }
    error.hidden = true;
    button.disabled = true;
    button.textContent = 'Sending…';
    fetch(${JSON.stringify(feedbackPath)}, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rating: Number(checked.value), comment: form.comment.value }),
    })
      .then(function (response) { return response.json().then(function (data) { return { ok: response.ok, data: data }; }); })
      .then(function (result) {
        if (!result.ok) throw new Error((result.data && result.data.error && result.data.error.message) || 'Could not send your feedback.');
        form.hidden = true;
        thanks.hidden = false;
        thanks.textContent = 'Thanks, your feedback is received.';
      })
      .catch(function (cause) {
        button.disabled = false;
        button.textContent = 'Send feedback';
        error.textContent = cause.message || 'Could not send your feedback. Try again.';
        error.hidden = false;
      });
  });
})();
</script>`;
}

/** The public page. `appUrl` is empty until D15's download-page address is confirmed. */
export function guestPageHtml(
  payload: GuestPayload,
  token: string,
  options: { appUrl?: string; supportEmail?: string; feedbackPath?: string } = {},
): string {
  const { appUrl, supportEmail = 'support@gabfix.ug', feedbackPath } = options;
  const booking = payload.booking;

  const body =
    payload.state === 'expired' || !booking
      ? `<section class="card">
  <h1>This link has ended</h1>
  <p>For privacy, booking details are only available for 30 days. To see your receipt or ask about your visit, contact the Gabfix team.</p>
  <p><a class="primary" href="mailto:${escapeHtml(supportEmail)}">Contact Gabfix</a></p>
</section>`
      : `${receiptSection(payload, supportEmail)}
${feedbackSection(payload, feedbackPath ?? `/guest/${token}/feedback`)}
<section class="card actions">
  <button type="button" class="secondary" onclick="window.print()">Save as PDF</button>
  ${
    appUrl
      ? `<a class="primary" href="${escapeHtml(appUrl)}">Open the Gabfix app</a>`
      : ''
  }
  <p class="muted">Questions? <a href="mailto:${escapeHtml(supportEmail)}">${escapeHtml(supportEmail)}</a></p>
</section>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex, nofollow" />
<meta name="referrer" content="no-referrer" />
<title>${escapeHtml(booking ? `Gabfix receipt ${booking.reference}` : 'Gabfix')}</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 20px 16px 48px; background: #F3F7F4; color: #16221A; font-family: -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
  main, .doc, .card { width: 100%; max-width: 560px; margin: 0 auto; }
  .doc, .card { background: #ffffff; border-radius: 16px; padding: 20px; box-shadow: 0 1px 2px rgba(22,34,26,0.06); }
  .card { margin-top: 16px; }
  .brand { display: flex; align-items: center; gap: 12px; padding-bottom: 16px; border-bottom: 2px solid #118E45; }
  .mark { width: 44px; height: 44px; object-fit: contain; display: block; flex: none; }
  .contact { font-size: 11px; color: #5F6F65; line-height: 1.5; margin: 4px 0 0; }
  .terms { margin-top: 20px; padding: 12px; border-radius: 10px; background: #F7F9F7; font-size: 11px; color: #5F6F65; line-height: 1.6; }
  .terms h3 { font-size: 12px; color: #16221A; margin: 0 0 6px; text-transform: none; letter-spacing: 0; }
  .terms ol { margin: 6px 0 0 18px; padding: 0; }
  .terms li { margin-bottom: 4px; }
  .sign { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; margin-top: 24px; font-size: 11px; color: #5F6F65; }
  .sign div { border-top: 1px solid #C9D6CD; padding-top: 6px; }
  .brand h1 { margin: 0; font-size: 18px; letter-spacing: -0.01em; }
  .brand p { margin: 2px 0 0; font-size: 12px; color: #5F6F65; }
  .status { margin-left: auto; font-size: 11px; font-weight: 700; padding: 6px 10px; border-radius: 999px; background: #E8F6EE; color: #1A5E2F; text-align: right; }
  h1 { font-size: 20px; margin: 0 0 8px; }
  h2 { font-size: 12px; text-transform: uppercase; letter-spacing: 0.06em; color: #5F6F65; margin: 22px 0 8px; }
  .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 18px; }
  .meta span { display: block; font-size: 11px; color: #5F6F65; margin-bottom: 2px; }
  .meta strong { font-size: 13px; font-weight: 600; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: 8px 0; font-size: 13px; vertical-align: top; border-bottom: 1px solid #DDE5DF; }
  td small { display: block; font-size: 11px; color: #5F6F65; }
  td.amount { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .credit { color: #1A5E2F; }
  .summary div { display: flex; justify-content: space-between; gap: 12px; padding: 6px 0; font-size: 13px; }
  .summary .grand { font-size: 15px; font-weight: 700; border-top: 1px solid #DDE5DF; margin-top: 4px; padding-top: 10px; }
  .payment { display: flex; justify-content: space-between; gap: 16px; padding: 10px 0; border-bottom: 1px solid #DDE5DF; font-size: 13px; }
  .payment span { display: block; font-size: 11px; color: #5F6F65; margin-top: 2px; }
  .muted { font-size: 12px; color: #5F6F65; line-height: 1.5; }
  .actions { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
  .actions .muted { flex-basis: 100%; margin: 4px 0 0; }
  button, .primary { display: inline-block; border: 0; border-radius: 999px; padding: 12px 18px; font-size: 14px; font-weight: 600; background: #118E45; color: #ffffff; text-decoration: none; cursor: pointer; font-family: inherit; }
  .secondary { background: #E8F6EE; color: #1A5E2F; }
  fieldset { border: 0; margin: 0 0 12px; padding: 0; }
  legend { font-size: 12px; color: #5F6F65; padding: 0; margin-bottom: 6px; }
  .star-input { display: flex; gap: 4px; font-size: 34px; line-height: 1; }
  .star-input label { cursor: pointer; color: #C9D6CD; }
  .star-input label.on { color: #F2A33A; }
  .star-input input { position: absolute; opacity: 0; width: 1px; height: 1px; }
  .star-input input:focus-visible + span { outline: 2px solid #118E45; outline-offset: 2px; border-radius: 4px; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
  .field { display: block; margin-bottom: 12px; }
  .field span { display: block; font-size: 12px; color: #5F6F65; margin-bottom: 6px; }
  textarea { width: 100%; border: 1px solid #C9D6CD; border-radius: 12px; padding: 10px 12px; font: inherit; font-size: 14px; resize: vertical; }
  .error { color: #B3261E; font-size: 13px; margin: 0 0 10px; }
  .thanks { color: #1A5E2F; font-weight: 600; }
  .comment { font-size: 14px; line-height: 1.5; }
  .doc footer { margin-top: 24px; padding-top: 12px; border-top: 1px solid #DDE5DF; font-size: 11px; line-height: 1.6; color: #5F6F65; }
  .doc footer a { color: inherit; }
  .stars { font-size: 26px; color: #F2A33A; letter-spacing: 2px; margin: 4px 0 8px; }
  @media print {
    body { background: #ffffff; padding: 0; }
    .doc, .card { box-shadow: none; border-radius: 0; padding: 0; max-width: none; }
    .actions, #feedback, .card { display: none !important; }
    .doc { display: block !important; }
    @page { margin: 16mm; }
  }
</style>
</head>
<body>
<main>
${body}
</main>
</body>
</html>`;
}
