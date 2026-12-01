import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { PENDING_PAYMENT_TTL_MS, parsePendingPayment } from '../src/lib/pendingPayment.ts';

const NOW = Date.parse('2026-12-02T10:00:00Z');

function saved(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    savedAt: NOW - 60_000,
    checkIn: '2026-12-20',
    checkOut: '2026-12-22',
    selectedRoomId: 'room-1',
    roomIds: ['room-1', 'room-2'],
    roomMode: 'manual',
    guests: { adults: 2, children: 1, infants: 0 },
    guestName: 'Maria Santos',
    guestEmail: 'maria@example.com',
    guestPhone: '09171234567',
    guestRequests: '',
    paymentChoice: 'Card',
    ...overrides,
  });
}

describe('parsePendingPayment', () => {
  test('reads a recent payment step with its selection and details', () => {
    const parsed = parsePendingPayment(saved(), NOW);
    assert.ok(parsed);
    assert.equal(parsed.checkIn, '2026-12-20');
    assert.deepEqual(parsed.roomIds, ['room-1', 'room-2']);
    assert.deepEqual(parsed.guests, { adults: 2, children: 1, infants: 0 });
    assert.equal(parsed.paymentChoice, 'Card');
  });

  test('refuses a payment step older than the window', () => {
    assert.equal(parsePendingPayment(saved({ savedAt: NOW - PENDING_PAYMENT_TTL_MS - 1 }), NOW), null);
  });

  test('refuses a step saved in the future', () => {
    assert.equal(parsePendingPayment(saved({ savedAt: NOW + 60_000 }), NOW), null);
  });

  test('refuses missing or unreadable data', () => {
    assert.equal(parsePendingPayment(null, NOW), null);
    assert.equal(parsePendingPayment('not json', NOW), null);
    assert.equal(parsePendingPayment('[]', NOW), null);
  });

  test('refuses a step with no rooms or a malformed date', () => {
    assert.equal(parsePendingPayment(saved({ roomIds: [] }), NOW), null);
    assert.equal(parsePendingPayment(saved({ roomIds: [1, 2] }), NOW), null);
    assert.equal(parsePendingPayment(saved({ checkIn: '20 Dec 2026' }), NOW), null);
  });

  test('refuses an unknown room mode or a missing guest detail', () => {
    assert.equal(parsePendingPayment(saved({ roomMode: 'mixed' }), NOW), null);
    assert.equal(parsePendingPayment(saved({ guestEmail: 42 }), NOW), null);
    assert.equal(parsePendingPayment(saved({ guests: { adults: 2, children: 1 } }), NOW), null);
  });

  test('accepts a step with no room chosen yet', () => {
    assert.equal(parsePendingPayment(saved({ selectedRoomId: null }), NOW)?.selectedRoomId, null);
  });
});
