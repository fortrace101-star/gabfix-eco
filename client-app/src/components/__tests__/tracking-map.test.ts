import { staleNote } from '@/components/booking/tracking-map';

const now = Date.parse('2026-12-01T10:00:00.000Z');
const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();

describe('staleNote', () => {
  it('says nothing for a fresh position or a missing timestamp', () => {
    expect(staleNote(ago(0), now)).toBeUndefined();
    expect(staleNote(undefined, now)).toBeUndefined();
    expect(staleNote('not-a-date', now)).toBeUndefined();
  });

  it('labels a position older than a minute', () => {
    expect(staleNote(ago(3), now)).toBe('Last seen 3 min ago');
  });

  it('gives up on a position older than five minutes', () => {
    expect(staleNote(ago(6), now)).toBe('Location unavailable');
  });
});
