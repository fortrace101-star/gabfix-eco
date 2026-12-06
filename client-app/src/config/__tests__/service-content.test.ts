import {
  genericServiceContent,
  normalizeServiceContent,
  serviceContentBySlug,
} from '@/config/service-content';

describe('normalizeServiceContent', () => {
  it('fills arrays the API does not send for a service with no bundled copy', () => {
    // `GET /services/{slug}` currently sends only these fields.
    const content = normalizeServiceContent('admin-added-service', {
      slug: 'admin-added-service',
      intro: 'Deep clean for move-outs.',
      cardImage: 'services/move-out.jpg',
      heroImage: 'services/move-out.jpg',
    });

    expect(content.intro).toBe('Deep clean for move-outs.');
    expect(content.includes.length).toBeGreaterThan(0);
    expect(content.excludes.length).toBeGreaterThan(0);
    expect(content.faqs.length).toBeGreaterThan(0);
    expect(content.rating).toBe(0);
    expect(content.reviewCount).toBe(0);
  });

  it('merges over bundled copy without losing fields the payload omits', () => {
    const local = serviceContentBySlug('home-clean');
    expect(local).toBeDefined();

    const content = normalizeServiceContent('home-clean', { intro: 'Server intro.' }, local);

    expect(content.intro).toBe('Server intro.');
    expect(content.includes).toEqual(local!.includes);
    expect(content.faqs).toEqual(local!.faqs);
    expect(content.slug).toBe('home-clean');
  });

  it('rejects malformed values instead of trusting the payload', () => {
    const content = normalizeServiceContent('broken', {
      includes: 'not-a-list' as unknown as string[],
      excludes: [null as unknown as string, '  ', 'Real exclusion'],
      faqs: [null, { question: '', answer: 'orphan' }, { question: 'Q?', answer: 'A.' }] as never,
      rating: Number.NaN,
    });

    expect(content.includes).toEqual(genericServiceContent('broken').includes);
    expect(content.excludes).toEqual(['Real exclusion']);
    expect(content.faqs).toEqual([{ question: 'Q?', answer: 'A.' }]);
    expect(content.rating).toBe(0);
  });
});

/**
 * Booking.md Section 10 (client): the summary page must tell an empty list ("the desk
 * cleared it, hide the section") apart from a missing one ("the API said nothing, use the
 * bundled copy").
 */
describe('normalizeServiceContent lists', () => {
  it('keeps an empty list empty instead of falling back', () => {
    const content = normalizeServiceContent('home-clean', {
      includes: [],
      excludes: [],
      highlights: [],
      prep: [],
      howItWorks: [],
    });

    expect(content.includes).toEqual([]);
    expect(content.excludes).toEqual([]);
    expect(content.highlights).toEqual([]);
    expect(content.prep).toEqual([]);
    expect(content.howItWorks).toEqual([]);
  });

  it('falls back to the generic copy when the remote value is missing', () => {
    const generic = genericServiceContent('home-clean');
    const content = normalizeServiceContent('home-clean', {});

    expect(content.includes).toEqual(generic.includes);
    expect(content.excludes).toEqual(generic.excludes);
    expect(content.highlights).toEqual(generic.highlights);
    expect(content.prep).toEqual(generic.prep);
    expect(content.howItWorks).toEqual(generic.howItWorks);
  });

  it('drops blank bullets and how-it-works steps without a title', () => {
    const content = normalizeServiceContent('home-clean', {
      includes: ['  Kitchen  ', '', '   '],
      howItWorks: [{ title: 'Book', body: 'Pick a slot' }, { title: '  ', body: 'ignored' }],
    });

    expect(content.includes).toEqual(['Kitchen']);
    expect(content.howItWorks).toEqual([{ title: 'Book', body: 'Pick a slot' }]);
  });
});
