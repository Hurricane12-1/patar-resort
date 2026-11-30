import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeVoucherData } from '../src/components/receipt/receiptTypes.ts';
import { describeVoucherPayment } from '../src/lib/voucherPayment.ts';

const booking = {
  id: 'a1b2c3d4-0000-4000-8000-000000000001',
  guest_name: 'Maria Santos',
  check_in: '2026-12-12',
  check_out: '2026-12-14',
  total_php: 3500,
  downpayment_php: 1750,
  payment_method: 'GCash',
};

const describe_ = (raw: any) => describeVoucherPayment(normalizeVoucherData({ ...booking, ...raw }));

describe('normalizeVoucherData payment fields', () => {
  test('a new online booking is unpaid and owes the downpayment now and the rest at check-in', () => {
    const v = normalizeVoucherData({ ...booking, status: 'pending', payment_status: 'unpaid' });
    assert.equal(v.paymentState, 'unpaid');
    assert.equal(v.amountPaid, 0);
    assert.equal(v.downpaymentAmount, 1750);
    assert.equal(v.balanceAmount, 1750);
  });

  test('once the downpayment is credited the booking is partly paid', () => {
    const v = normalizeVoucherData({ ...booking, status: 'confirmed', payment_status: 'partially_paid' });
    assert.equal(v.paymentState, 'partially_paid');
    assert.equal(v.amountPaid, 1750);
    assert.equal(v.balanceAmount, 1750);
  });

  test('a stay paid in full has nothing due at check-in', () => {
    const v = normalizeVoucherData({ ...booking, payment_status: 'paid' });
    assert.equal(v.amountPaid, 3500);
    assert.equal(v.balanceAmount, 0);
  });

  test('a refund request or a refund leaves nothing due', () => {
    assert.equal(normalizeVoucherData({ ...booking, payment_status: 'refund_pending' }).balanceAmount, 0);
    assert.equal(normalizeVoucherData({ ...booking, payment_status: 'refunded' }).balanceAmount, 0);
  });

  test('a front desk booking keeps its own downpayment split', () => {
    const v = normalizeVoucherData({ ...booking, downpayment_php: 1050, payment_status: 'partially_paid' });
    assert.equal(v.downpaymentAmount, 1050);
    assert.equal(v.balanceAmount, 2450);
  });

  test('a missing downpayment falls back to half of the total', () => {
    const v = normalizeVoucherData({ total_php: 3000, payment_status: 'unpaid' });
    assert.equal(v.downpaymentAmount, 1500);
    assert.equal(v.balanceAmount, 1500);
  });

  test('camelCase fields from other screens are still read', () => {
    const v = normalizeVoucherData({ totalAmount: 2000, downpaymentAmount: 500, paymentStatus: 'partially_paid' });
    assert.equal(v.paymentState, 'partially_paid');
    assert.equal(v.amountPaid, 500);
    assert.equal(v.balanceAmount, 1500);
  });
});

describe('describeVoucherPayment', () => {
  test('a confirmed, partly paid booking keeps the familiar wording with the right split', () => {
    const view = describe_({ status: 'confirmed', payment_status: 'partially_paid' });
    assert.deepEqual(view.reservation, { label: 'Official Confirmed Reservation', tone: 'good' });
    assert.deepEqual(view.downpayment, { title: '50% Downpayment (Verified)', note: 'Secured via GCash', amount: 1750, tone: 'paid' });
    assert.deepEqual(view.balance, {
      title: '50% Balance Due Upon Arrival',
      note: 'Payable at Front Desk check-in (Cash / GCash / Card)',
      amount: 1750,
      tone: 'due',
    });
    assert.deepEqual(view.summary, { downpayment: '50% Downpayment Paid: ₱1,750 (GCash)', balance: '50% Check-in Balance: ₱1,750' });
    assert.deepEqual(view.itinerary, {
      status: 'CONFIRMED & GUARANTEED (50% DEPOSIT PAID)',
      downpayment: '50% Downpayment   : PHP 1,750 [PAID via GCash]',
      balance: '50% Due at Checkin: PHP 1,750 [PAYABLE UPON ARRIVAL]',
    });
  });

  test('the percentages come from the amounts, so a 30% desk booking says 30 and 70', () => {
    const view = describe_({ status: 'confirmed', payment_status: 'partially_paid', downpayment_php: 1050 });
    assert.equal(view.downpayment.title, '30% Downpayment (Verified)');
    assert.equal(view.balance.title, '70% Balance Due Upon Arrival');
    assert.equal(view.itinerary.status, 'CONFIRMED & GUARANTEED (30% DEPOSIT PAID)');
  });

  test('a booking with no total shows plain labels without a percentage', () => {
    const view = describe_({ total_php: 0, downpayment_php: 0, payment_status: 'unpaid' });
    assert.equal(view.downpayment.title, 'Downpayment Due');
    assert.equal(view.balance.title, 'Balance Due Upon Arrival');
  });

  test('an unpaid booking never says the downpayment is verified or paid', () => {
    const view = describe_({ status: 'pending', payment_status: 'unpaid' });
    assert.deepEqual(view.reservation, { label: 'Reservation Pending Confirmation', tone: 'wait' });
    assert.deepEqual(view.downpayment, { title: '50% Downpayment Due', note: 'Not yet paid · GCash', amount: 1750, tone: 'due' });
    assert.equal(view.balance.tone, 'neutral');
    assert.equal(view.balance.amount, 1750);
    assert.equal(view.itinerary.status, 'PENDING CONFIRMATION (DOWNPAYMENT NOT YET PAID)');
    assert.equal(view.itinerary.downpayment, '50% Downpayment   : PHP 1,750 [NOT YET PAID - GCash]');
    assert.equal(view.summary.downpayment, '50% Downpayment Due (not yet paid): ₱1,750 (GCash)');
    const everything = JSON.stringify(view);
    assert.doesNotMatch(everything, /Verified|PAID via|DEPOSIT PAID|Official Confirmed/);
  });

  test('a stay paid in full shows the full amount and nothing due', () => {
    const view = describe_({ status: 'confirmed', payment_status: 'paid' });
    assert.deepEqual(view.downpayment, { title: 'Paid in Full (Verified)', note: 'Secured via GCash', amount: 3500, tone: 'paid' });
    assert.deepEqual(view.balance, { title: 'Nothing Due Upon Arrival', note: 'This stay is fully paid.', amount: 0, tone: 'neutral' });
    assert.equal(view.summary.downpayment, 'Paid in Full: ₱3,500 (GCash)');
    assert.equal(view.itinerary.status, 'CONFIRMED (PAID IN FULL)');
    assert.equal(view.itinerary.balance, 'Due at Checkin    : PHP 0 [NOTHING DUE]');
  });

  test('a refund request and a refund are shown as such', () => {
    const pending = describe_({ status: 'cancelled', payment_status: 'refund_pending' });
    assert.deepEqual(pending.reservation, { label: 'Reservation Cancelled', tone: 'bad' });
    assert.equal(pending.downpayment.title, 'Refund Pending');
    assert.equal(pending.downpayment.tone, 'refund');
    assert.equal(pending.downpayment.amount, 1750);
    assert.equal(pending.balance.title, 'No Balance Due');
    assert.equal(pending.itinerary.status, 'CANCELLED (REFUND PENDING)');

    const done = describe_({ status: 'cancelled', payment_status: 'refunded' });
    assert.equal(done.downpayment.title, 'Refunded');
    assert.equal(done.itinerary.status, 'CANCELLED (REFUNDED)');
  });

  test('a cancelled booking that was never paid says so', () => {
    const view = describe_({ status: 'cancelled', payment_status: 'unpaid' });
    assert.equal(view.reservation.label, 'Reservation Cancelled');
    assert.equal(view.itinerary.status, 'CANCELLED (DOWNPAYMENT NOT YET PAID)');
  });

  test('the payment method shown is the one on the booking', () => {
    const view = describe_({ payment_status: 'partially_paid', payment_method: 'Maya' });
    assert.equal(view.downpayment.note, 'Secured via Maya');
    assert.equal(view.summary.downpayment, '50% Downpayment Paid: ₱1,750 (Maya)');
  });

  test('a split that is not a whole percentage is rounded, not invented', () => {
    const view = describe_({ total_php: 3737, downpayment_php: 1869, payment_status: 'partially_paid' });
    assert.equal(view.downpayment.title, '50% Downpayment (Verified)');
    assert.equal(view.balance.title, '50% Balance Due Upon Arrival');
  });
});
