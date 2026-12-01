
import { receiptContact, receiptModel, receiptHtml } from '@/lib/receipt';
import type { SavedBooking } from '@/store/bookings';

describe('receiptContact', () => {
  it('exports the printable support channels', () => {
    const contact = receiptContact();
    expect(contact.email).toBe('support@gabfix.ug');
    expect(contact.whatsapp).toBe('https://wa.me/256772000000');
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

  it('renders a fixed-price receipt with no VAT, materials or extras lines', () => {
    const model = receiptModel(fixedBooking);
    expect(model.lines).toEqual([
      { label: 'Carpet cleaning (4 h × 1 cleaner)', value: 'UGX 85,000' },
    ]);
    expect(model.total).toBe(85000);
  });

  it('embeds the support contact in the printable document', () => {
    const html = receiptHtml(fixedBooking);
    expect(html).toContain('support@gabfix.ug');
    expect(html).toContain('https://wa.me/256772000000');
  });
});
