import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BOOKING_STAGE_CATEGORIES,
  classifyTicketBookingStage,
} from '../src/lib/ticketBookingCategory.ts';

describe('ticketBookingCategory', () => {
  const today = '2026-12-10';

  test('provides distinct Green, Yellow, Orange, Gray, and Red legend entries', () => {
    const colors = BOOKING_STAGE_CATEGORIES.map((c) => c.colorName);
    assert.deepEqual(colors, ['green', 'yellow', 'orange', 'gray', 'red']);
  });

  test('classifies checked-in, upcoming check-in, recent checkout, old stays, and cancelled stays', () => {
    assert.equal(
      classifyTicketBookingStage({ status: 'checked_in', check_in: '2026-12-09', check_out: '2026-12-11' }, today).colorName,
      'green'
    );
    assert.equal(
      classifyTicketBookingStage({ status: 'confirmed', check_in: '2026-12-12', check_out: '2026-12-14' }, today).colorName,
      'yellow'
    );
    assert.equal(
      classifyTicketBookingStage({ status: 'checked_out', check_in: '2026-12-05', check_out: '2026-12-07' }, today).colorName,
      'orange'
    );
    assert.equal(
      classifyTicketBookingStage({ status: 'checked_out', check_in: '2025-04-10', check_out: '2025-04-12' }, today).colorName,
      'gray'
    );
    assert.equal(
      classifyTicketBookingStage({ status: 'cancelled', check_in: '2026-12-10', check_out: '2026-12-11' }, today).colorName,
      'red'
    );
    assert.equal(
      classifyTicketBookingStage({ status: 'no_show', check_in: '2026-12-08', check_out: '2026-12-09' }, today).colorName,
      'red'
    );
  });
});
