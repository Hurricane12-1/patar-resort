import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { stayPayment } from '../src/lib/stayPayment.ts';

describe('stayPayment', () => {
  test('a fully paid stay has nothing left to pay', () => {
    assert.deepEqual(
      stayPayment({ payment_status: 'paid', total_php: 3500, downpayment_php: 1750 }),
      { state: 'paid', total: 3500, paid: 3500, balance: 0 },
    );
  });

  test('a partly paid stay owes the total minus the downpayment', () => {
    assert.deepEqual(
      stayPayment({ payment_status: 'partially_paid', total_php: 3500, downpayment_php: 1750 }),
      { state: 'partially_paid', total: 3500, paid: 1750, balance: 1750 },
    );
  });

  test('a downpayment larger than the total is capped at the total', () => {
    const result = stayPayment({ payment_status: 'partially_paid', total_php: 1000, downpayment_php: 1500 });
    assert.equal(result.paid, 1000);
    assert.equal(result.balance, 0);
  });

  test('an unpaid stay owes the whole total, even when a downpayment is set', () => {
    assert.deepEqual(
      stayPayment({ payment_status: 'unpaid', total_php: 3500, downpayment_php: 1750 }),
      { state: 'unpaid', total: 3500, paid: 0, balance: 3500 },
    );
  });

  test('a missing or unknown status counts as unpaid', () => {
    for (const payment_status of [undefined, null, '', 'confirmed']) {
      const result = stayPayment({ payment_status, total_php: 2000 });
      assert.equal(result.state, 'unpaid');
      assert.equal(result.paid, 0);
      assert.equal(result.balance, 2000);
    }
  });

  test('status words in other case or spacing still match', () => {
    assert.equal(stayPayment({ payment_status: 'Partially Paid', total_php: 100, downpayment_php: 40 }).paid, 40);
    assert.equal(stayPayment({ payment_status: ' PARTIALLY-PAID ', total_php: 100, downpayment_php: 40 }).balance, 60);
    assert.equal(stayPayment({ payment_status: 'PAID', total_php: 100 }).balance, 0);
  });

  test('a booking with no total shows 0, not a made-up amount', () => {
    assert.deepEqual(stayPayment({ payment_status: 'paid' }), { state: 'paid', total: 0, paid: 0, balance: 0 });
    assert.deepEqual(stayPayment({ payment_status: 'unpaid', total_php: null }), { state: 'unpaid', total: 0, paid: 0, balance: 0 });
  });

  test('the total can come from total_price or total_amount, and total_php wins', () => {
    assert.equal(stayPayment({ payment_status: 'paid', total_price: 900 }).total, 900);
    assert.equal(stayPayment({ payment_status: 'paid', total_amount: 800 }).total, 800);
    assert.equal(stayPayment({ payment_status: 'paid', total_php: 700, total_price: 900 }).total, 700);
  });

  test('amounts sent as text are read as numbers', () => {
    const result = stayPayment({ payment_status: 'partially_paid', total_php: '3500', downpayment_php: '1750' });
    assert.equal(result.paid, 1750);
    assert.equal(result.balance, 1750);
  });

  test('negative or non-numeric amounts count as 0', () => {
    assert.equal(stayPayment({ payment_status: 'paid', total_php: -5 }).total, 0);
    assert.equal(stayPayment({ payment_status: 'paid', total_php: 'abc' }).total, 0);
    assert.equal(stayPayment({ payment_status: 'partially_paid', total_php: 500, downpayment_php: -50 }).paid, 0);
  });

  test('the balance has no rounding noise', () => {
    assert.equal(stayPayment({ payment_status: 'partially_paid', total_php: 0.3, downpayment_php: 0.1 }).balance, 0.2);
    assert.equal(stayPayment({ payment_status: 'partially_paid', total_php: 1437.5, downpayment_php: 718.75 }).balance, 718.75);
  });

  test('a refund request or a refund leaves no balance', () => {
    assert.deepEqual(
      stayPayment({ payment_status: 'refund_pending', total_php: 3500, downpayment_php: 1750 }),
      { state: 'refund_pending', total: 3500, paid: 1750, balance: 0 },
    );
    assert.deepEqual(
      stayPayment({ payment_status: 'refunded', total_php: 3500 }),
      { state: 'refunded', total: 3500, paid: 3500, balance: 0 },
    );
  });

  test('no booking at all is an unpaid stay with no amounts', () => {
    assert.deepEqual(stayPayment(null), { state: 'unpaid', total: 0, paid: 0, balance: 0 });
    assert.deepEqual(stayPayment(undefined), { state: 'unpaid', total: 0, paid: 0, balance: 0 });
  });
});
