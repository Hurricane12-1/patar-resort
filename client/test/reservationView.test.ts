import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIONS_THAT_OPEN_ANOTHER_DIALOG,
  reservationFolioCode,
  reservationGuestName,
  reservationNotes,
  reservationPaymentLabel,
  reservationPaymentTone,
  reservationPhone,
  reservationStatusLabel,
  reservationStatusTone,
} from '../src/lib/reservationView.ts';

describe('reservation labels', () => {
  test('names the stay status the way the list does', () => {
    assert.equal(reservationStatusLabel('checked_in'), 'Checked in');
    assert.equal(reservationStatusLabel('no_show'), 'No-show');
    assert.equal(reservationStatusLabel(null), 'Pending');
    assert.equal(reservationStatusLabel('late_checkout'), 'Late checkout');
  });

  test('names each payment state and tones it', () => {
    assert.equal(reservationPaymentLabel('paid'), 'Paid');
    assert.equal(reservationPaymentLabel('partially_paid'), 'Partial');
    assert.equal(reservationPaymentLabel('refund_pending'), 'Refund due');
    assert.equal(reservationPaymentTone('partially_paid'), 'caution');
    assert.equal(reservationPaymentTone('refunded'), 'neutral');
  });

  test('tones a cancelled stay as negative and a confirmed one as positive', () => {
    assert.equal(reservationStatusTone('cancelled'), 'negative');
    assert.equal(reservationStatusTone('confirmed'), 'positive');
  });
});

describe('reservation details', () => {
  test('uses the profile name and phone when the booking has none', () => {
    const booking = { profiles: { full_name: 'Jay NyYy', phone: '09999999999' } };
    assert.equal(reservationGuestName(booking), 'Jay NyYy');
    assert.equal(reservationPhone(booking), '09999999999');
    assert.equal(reservationGuestName({}), 'Guest User');
    assert.equal(reservationPhone({}), '');
  });

  test('shows the booking code, or builds one from the id', () => {
    assert.equal(reservationFolioCode({ booking_code: 'RV-2026-739390' }), 'RV-2026-739390');
    assert.equal(reservationFolioCode({ id: 'a1b2c3d4-0000-4000' }), 'RV-A1B2C3D4');
  });

  test('leaves the internal tags out of the notes', () => {
    assert.equal(reservationNotes({ notes: '[BookingType: cottage] Late arrival   [Unit 3]' }), 'Late arrival');
    assert.equal(reservationNotes({ notes: null }), '');
  });
});

describe('ACTIONS_THAT_OPEN_ANOTHER_DIALOG', () => {
  test('lists only the actions that open another dialog', () => {
    assert.equal(ACTIONS_THAT_OPEN_ANOTHER_DIALOG.has('remove'), true);
    assert.equal(ACTIONS_THAT_OPEN_ANOTHER_DIALOG.has('edit'), true);
    assert.equal(ACTIONS_THAT_OPEN_ANOTHER_DIALOG.has('checked_in'), false);
    assert.equal(ACTIONS_THAT_OPEN_ANOTHER_DIALOG.has('cancelled'), false);
  });
});
