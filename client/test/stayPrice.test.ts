import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { computeStayPrice, nightsBetween } from '../src/lib/stayPrice.ts';
import { computeGuestStayTotal } from '../../server/src/lib/guestStayPricing.js';

describe('computeStayPrice', () => {
  test('weekday nights cost the room rate and nothing else', () => {
    assert.deepEqual(
      computeStayPrice(2000, '2026-12-07', '2026-12-09'),
      { baseRate: 2000, nights: 2, nightsTotal: 4000, grandTotal: 4000 },
    );
  });

  test('Friday and Saturday nights cost 15% more', () => {
    assert.equal(computeStayPrice(2000, '2026-12-11', '2026-12-13').grandTotal, 4600);
  });

  test('a stay that reaches the weekend mixes both rates', () => {
    assert.equal(computeStayPrice(2000, '2026-12-10', '2026-12-13').grandTotal, 2000 + 2300 + 2300);
  });

  test('the price has no cleaning, conservation or tax line', () => {
    const price = computeStayPrice(3500, '2026-12-07', '2026-12-08');
    assert.deepEqual(Object.keys(price).sort(), ['baseRate', 'grandTotal', 'nights', 'nightsTotal']);
    assert.equal(price.grandTotal, price.nightsTotal);
  });

  test('missing or reversed dates cost nothing', () => {
    const empty = { baseRate: 2000, nights: 0, nightsTotal: 0, grandTotal: 0 };
    assert.deepEqual(computeStayPrice(2000, null, '2026-12-09'), empty);
    assert.deepEqual(computeStayPrice(2000, '2026-12-09', '2026-12-07'), empty);
    assert.equal(nightsBetween('2026-12-07', '2026-12-07'), 0);
  });
});

describe('the booking page and the server agree', () => {
  const addDays = (iso: string, days: number): string => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);

  test('both give the same price for many rates and stays', () => {
    const rates = [1500, 2250, 3999, 12500];
    const starts = ['2026-12-07', '2026-12-10', '2026-12-11', '2026-12-12', '2027-01-01', '2027-03-28'];
    for (const rate of rates) {
      for (const start of starts) {
        for (let length = 1; length <= 9; length += 1) {
          const end = addDays(start, length);
          const page = computeStayPrice(rate, start, end);
          const server = computeGuestStayTotal({ rate_php: rate, check_in: start, check_out: end });
          assert.equal(page.nights, server.nights, `${rate} ${start} to ${end}: nights`);
          assert.equal(page.grandTotal, server.grandTotal, `${rate} ${start} to ${end}: total`);
        }
      }
    }
  });
});
