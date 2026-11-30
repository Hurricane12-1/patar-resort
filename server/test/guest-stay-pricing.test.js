import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { computeGuestStayTotal } from '../src/lib/guestStayPricing.js';

describe('computeGuestStayTotal', () => {
  test('weekday nights cost the room rate and nothing else', () => {
    assert.deepEqual(
      computeGuestStayTotal({ rate_php: 2000, check_in: '2026-12-07', check_out: '2026-12-09' }),
      { nights: 2, nightsTotal: 4000, grandTotal: 4000 },
    );
  });

  test('Friday and Saturday nights cost 15% more', () => {
    const price = computeGuestStayTotal({ rate_php: 2000, check_in: '2026-12-11', check_out: '2026-12-13' });
    assert.equal(price.nights, 2);
    assert.equal(price.grandTotal, 4600);
  });

  test('a stay that reaches the weekend mixes both rates', () => {
    const price = computeGuestStayTotal({ rate_php: 2000, check_in: '2026-12-10', check_out: '2026-12-13' });
    assert.equal(price.grandTotal, 2000 + 2300 + 2300);
  });

  test('the total has no cleaning, conservation or tax line', () => {
    const price = computeGuestStayTotal({ rate_php: 3500, check_in: '2026-12-07', check_out: '2026-12-08' });
    assert.deepEqual(Object.keys(price).sort(), ['grandTotal', 'nights', 'nightsTotal']);
    assert.equal(price.grandTotal, 3500);
  });

  test('a stay with no nights costs nothing', () => {
    const empty = { nights: 0, nightsTotal: 0, grandTotal: 0 };
    assert.deepEqual(computeGuestStayTotal({ rate_php: 2000, check_in: '2026-12-07', check_out: '2026-12-07' }), empty);
    assert.deepEqual(computeGuestStayTotal({ rate_php: 2000, check_in: '2026-12-09', check_out: '2026-12-07' }), empty);
  });

  test('a rate that is not a number costs nothing', () => {
    const price = computeGuestStayTotal({ rate_php: 'abc', check_in: '2026-12-07', check_out: '2026-12-09' });
    assert.equal(price.grandTotal, 0);
  });
});
