import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIONS_THAT_OPEN_ANOTHER_DIALOG,
  isActiveReservationFolio,
  isUpcomingReservationFolio,
  reservationFolioCode,
  reservationGuestName,
  reservationNotes,
  reservationPaymentLabel,
  reservationPaymentTone,
  reservationPhone,
  reservationStatusLabel,
  reservationStatusTone,
  sortLatestActiveReservations,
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

describe('active reservation list filtering', () => {
  test('excludes checked_out and closed stays while keeping requests, checked_in, and confirmed', () => {
    assert.equal(isActiveReservationFolio({ status: 'pending' }), true);
    assert.equal(isActiveReservationFolio({ status: 'confirmed' }), true);
    assert.equal(isActiveReservationFolio({ status: 'checked_in' }), true);
    assert.equal(isActiveReservationFolio({ status: 'on_hold' }), true);
    assert.equal(isActiveReservationFolio({ status: 'checked_out' }), false);
    assert.equal(isActiveReservationFolio({ status: 'cancelled' }), false);
    assert.equal(isActiveReservationFolio({ status: 'no_show' }), false);
  });

  test('counts only upcoming and active checked-in folios in the sidebar badge', () => {
    const today = '2026-12-10';
    assert.equal(isUpcomingReservationFolio({ status: 'confirmed', check_in: '2026-12-12', check_out: '2026-12-13' }, today), true);
    assert.equal(isUpcomingReservationFolio({ status: 'pending', check_in: '2026-12-10', check_out: '2026-12-11' }, today), true);
    assert.equal(isUpcomingReservationFolio({ status: 'checked_in', check_in: '2026-12-09', check_out: '2026-12-11' }, today), true);
    assert.equal(isUpcomingReservationFolio({ status: 'confirmed', check_in: '2026-12-08', check_out: '2026-12-09' }, today), false);
    assert.equal(isUpcomingReservationFolio({ status: 'checked_out', check_in: '2026-12-15', check_out: '2026-12-16' }, today), false);
    assert.equal(isUpcomingReservationFolio({ status: 'cancelled', check_in: '2026-12-15', check_out: '2026-12-16' }, today), false);
  });

  test('orders active folios with the newest requests and check-ins first', () => {
    const ordered = sortLatestActiveReservations([
      { id: 'old', created_at: '2026-12-08T10:00:00+08:00', check_in: '2026-12-20' },
      { id: 'newest', created_at: '2026-12-10T03:00:00+08:00', check_in: '2026-12-12' },
      { id: 'mid', created_at: '2026-12-09T15:00:00+08:00', check_in: '2026-12-15' },
    ]);
    assert.deepEqual(ordered.map((r) => r.id), ['newest', 'mid', 'old']);
  });
});
