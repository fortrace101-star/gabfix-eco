import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanerRating,
  summarizeSatisfaction,
  technicianAverage,
} from '../src/lib/ratings.ts';
import { completionRate, revenueByDay } from '../src/lib/report-totals.ts';

test('summarizeSatisfaction is null when there are no ratings', () => {
  assert.equal(summarizeSatisfaction([], []), null);
});

test('summarizeSatisfaction averages guest feedback and app service reviews', () => {
  const summary = summarizeSatisfaction(
    [{ bookingId: 'b1', rating: 5 }, { bookingId: 'b2', rating: 4 }],
    [{ bookingId: 'b3', rating: 3 }],
  );
  assert.deepEqual(summary, { average: '4.0', count: 3 });
});

test('summarizeSatisfaction counts a booking rated in both places once', () => {
  const summary = summarizeSatisfaction(
    [{ bookingId: 'b1', rating: 2 }],
    [{ bookingId: 'b1', rating: 4 }, { bookingId: 'b2', rating: 5 }],
  );
  assert.deepEqual(summary, { average: '3.5', count: 2 });
});

test('summarizeSatisfaction ignores ratings outside 1 to 5', () => {
  const summary = summarizeSatisfaction(
    [{ bookingId: 'b1', rating: 0 }, { bookingId: 'b2', rating: Number.NaN }],
    [{ bookingId: 'b3', rating: 6 }, { bookingId: 'b4', rating: 4 }],
  );
  assert.deepEqual(summary, { average: '4.0', count: 1 });
});

test('technicianAverage uses only that technician reviews and ignores missing ratings', () => {
  const rows = [
    { technician_id: 't1', rating: 5 },
    { technician_id: 't2', rating: 1 },
    { technician_id: 't1', rating: 3 },
    { technician_id: 't1', rating: null },
  ];
  assert.equal(technicianAverage(rows, 't1'), 4);
  assert.equal(technicianAverage(rows, 'missing'), null);
});

test('cleanerRating uses real reviews and rounds to one decimal', () => {
  assert.equal(cleanerRating(4.25, 5), 4.3);
  assert.equal(cleanerRating(3.66, 0), 3.7);
});

test('cleanerRating falls back to the priority formula when there are no reviews', () => {
  assert.equal(cleanerRating(null, 0), 3.8);
  assert.equal(cleanerRating(null, 3), 4.4);
  assert.equal(cleanerRating(null, 5), 4.8);
});

test('revenueByDay returns real counts and paid totals for the last days', () => {
  const bookings = [
    { dateISO: '2026-12-18', paid: 50000 },
    { dateISO: '2026-12-20', paid: 20000 },
    { dateISO: '2026-12-20', paid: 30000 },
    { dateISO: '—', paid: 99999 },
  ];
  // The window ends at the latest booking date.
  const series = revenueByDay(bookings, 7, '2026-12-22');
  assert.equal(series.length, 7);
  assert.equal(series[0].dateISO, '2026-12-14');
  assert.equal(series.at(-1).dateISO, '2026-12-20');
  const dec18 = series.find((point) => point.dateISO === '2026-12-18');
  assert.deepEqual(dec18, { dateISO: '2026-12-18', value: 50000, count: 1 });
  assert.deepEqual(series.at(-1), { dateISO: '2026-12-20', value: 50000, count: 2 });
});

test('revenueByDay falls back to today when there are no valid bookings', () => {
  const series = revenueByDay([{ dateISO: '—', paid: 1000 }], 3, '2026-12-22');
  assert.deepEqual(
    series.map((point) => point.dateISO),
    ['2026-12-20', '2026-12-21', '2026-12-22'],
  );
  assert.ok(series.every((point) => point.value === 0 && point.count === 0));
});

test('completionRate guards an empty list and rounds the share', () => {
  assert.equal(completionRate([]), 0);
  assert.equal(
    completionRate([
      { status: 'Completed' },
      { status: 'Completed' },
      { status: 'Cancelled' },
    ]),
    67,
  );
});
