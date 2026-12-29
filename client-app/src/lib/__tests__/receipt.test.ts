
import { clearCustomExtras, registerCustomExtras } from '@/lib/pricing';
import {
  receiptContact,
  receiptHtml,
  receiptModel,
  receiptModelFromServer,
} from '@/lib/receipt';
import type { SavedBooking } from '@/store/bookings';

beforeAll(() => {
  registerCustomExtras([
    { id: 'laundry', name: 'Laundry', description: '', minutes: 30, price: 10_000 },
  ]);
});

afterAll(() => {
  clearCustomExtras();
});

describe('receiptContact', () => {
  it('exports the printable support channels', () => {
    const contact = receiptContact();
    expect(contact.email).toBe('gabfixuganda@gmail.com');
    expect(contact.whatsapp).toBe('https://wa.me/256752777773');
  });
});

describe('receiptModel and receiptHtml review price preview fix', () => {
  const fixedBooking: SavedBooking = {
    id: 'GBX-REVIEW-1',
    serviceSlug: 'carpet-clean',
    status: 'upcoming',
    createdAtISO: '2026-12-05T09:00:00.000Z',
    dateISO: '2026-12-05',
    startTime: '09:00',
    serviceName: 'Carpet cleaning',
    hours: 4,
    cleaners: 1,
    area: 'Ntinda',
    street: 'Plot 14, Ntinda Road',
    paymentMethod: 'mtn',
    paymentPlan: 'full_now',
    total: 85000,
    paid: 85000,
    balance: 0,
    rebook: {
      pricing: { mode: 'fixed', fixedPrice: 85000 },
      details: { cleaners: 1, hours: 4, frequency: 'once', materials: false },
      addOns: ['laundry'],
      promoCode: '',
    },
  };

  it('renders a fixed-price receipt with the add-ons folded into the service line', () => {
    const model = receiptModel(fixedBooking);
    // Add-ons are priced into the fixed price, so the service line carries the full amount
    // and there is no separate extras line.
    expect(model.lines).toEqual([
      { label: 'Carpet cleaning (4 h × 1 cleaner)', value: 'UGX 95,000' },
    ]);
    expect(model.total).toBe(95000);
  });

  it('embeds the support contact in the printable document', () => {
    const html = receiptHtml(fixedBooking);
    expect(html).toContain('gabfixuganda@gmail.com');
    expect(html).toContain('https://wa.me/256752777773');
  });
});

describe('receiptModelFromServer', () => {
  const serverReceipt = {
    id: 'uuid-1',
    reference: 'GBX-DESK1',
    status: 'confirmed',
    issuedAt: '2026-11-29T09:00:00.000Z',
    serviceDate: '2026-12-03T07:00:00+00:00',
    serviceEnd: null,
    billedHours: 2,
    customerName: 'Alice',
    address: 'Plot 12 Ntinda Rd, Ntinda',
    lines: [{ label: 'Home cleaning', quantity: 1, unitPrice: 100000, amount: 100000 }],
    subtotal: 100000,
    promoCode: 'WELCOME',
    promoDiscount: 15000,
    total: 85000,
    paid: 85000,
    balance: 0,
    paymentMethod: 'mtn_momo',
    payments: [
      { amount: 85000, method: 'mtn_momo', paidAt: '2026-11-29T09:05:00.000Z', kind: 'deposit' },
    ],
  };

  it('prints the desk numbers and itemises the promo', () => {
    const model = receiptModelFromServer(serverReceipt);

    expect(model.id).toBe('GBX-DESK1');
    expect(model.status).toBe('Confirmed');
    expect(model.lines).toEqual([
      { label: 'Home cleaning', value: 'UGX 100,000' },
      { label: 'Promo (WELCOME)', value: '−UGX 15,000' },
    ]);
    expect(model.total).toBe(85000);
    expect(model.paid).toBe(85000);
    expect(model.balance).toBe(0);
    expect(model.method).toBe('MTN Mobile Money');
    expect(model.paymentKind).toBe('Deposit');
  });

  it('ties a total the lines do not explain to an Adjustments line', () => {
    const model = receiptModelFromServer({
      ...serverReceipt,
      promoDiscount: 0,
      promoCode: null,
      total: 101000,
    });

    expect(model.lines.at(-1)).toEqual({ label: 'Adjustments', value: 'UGX 1,000' });
  });

  it('drives the printable document from the server model', () => {
    const model = receiptModelFromServer(serverReceipt);
    const html = receiptHtml(
      {
        id: 'GBX-DESK1',
        serviceSlug: 'home-cleaning',
        serviceName: 'Home cleaning',
        status: 'upcoming',
        createdAtISO: '2026-11-29T09:00:00.000Z',
        cleaners: 1,
        hours: 2,
        total: 85000,
        paid: 85000,
        balance: 0,
      },
      model,
    );

    expect(html).toContain('GBX-DESK1');
    expect(html).toContain('Promo (WELCOME)');
  });
});

describe('receiptModel with item-based fixed pricing', () => {
  const itemBooking: SavedBooking = {
    id: 'GBX-ITEMS-1',
    serviceSlug: 'mattress-clean',
    status: 'upcoming',
    createdAtISO: '2026-12-23T09:00:00.000Z',
    dateISO: '2026-12-24',
    startTime: '09:00',
    serviceName: 'Mattress cleaning',
    hours: 4,
    cleaners: 1,
    area: 'Ntinda',
    street: 'Plot 14, Ntinda Road',
    paymentMethod: 'mtn',
    paymentPlan: 'full_now',
    total: 120_000,
    paid: 120_000,
    balance: 0,
    rebook: {
      pricing: {
        mode: 'fixed',
        fixedPrice: 30_000,
        items: [
          { id: 'single', name: 'Single', price: 30_000, durationMinutes: 45, maxQuantity: 10 },
          { id: 'king', name: 'King', price: 60_000, durationMinutes: 75, maxQuantity: 3 },
        ],
      },
      details: { cleaners: 1, hours: 4, frequency: 'once', materials: false },
      addOns: [],
      items: [
        { optionId: 'single', quantity: 2 },
        { optionId: 'king', quantity: 1 },
      ],
    },
  };

  it('shows one receipt line per item with the saved names and prices', () => {
    const model = receiptModel(itemBooking);
    expect(model.lines).toEqual([
      { label: 'Single (× 2)', value: 'UGX 60,000' },
      { label: 'King (× 1)', value: 'UGX 60,000' },
    ]);
    expect(model.total).toBe(120_000);
  });
});

