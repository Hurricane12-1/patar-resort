import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  countOpenTickets,
  paginateTickets,
  summarizeTicketCounts,
  TICKET_LEDGER_PAGE_SIZE,
} from '../src/lib/ticketCounts.ts';

describe('ticketCounts', () => {
  test('counts open and in_progress tickets as active for the Ticket Ledger badge', () => {
    const tickets = [
      { id: '1', status: 'open' },
      { id: '2', status: 'in_progress' },
      { id: '3', status: 'resolved' },
      { id: '4', status: 'closed' },
      { id: '5', status: 'OPEN' },
    ];

    assert.deepEqual(summarizeTicketCounts(tickets), {
      open: 2,
      inProgress: 1,
      resolved: 1,
      closed: 1,
      active: 3,
    });
    assert.equal(countOpenTickets(tickets), 3);
  });

  test('returns zero when only resolved/closed tickets remain or input is empty', () => {
    assert.equal(countOpenTickets([{ status: 'resolved' }, { status: 'closed' }]), 0);
    assert.equal(countOpenTickets([]), 0);
    assert.equal(countOpenTickets(null), 0);
  });

  test('paginates tickets to a maximum of 10 rows per page and clamps out-of-range pages', () => {
    assert.equal(TICKET_LEDGER_PAGE_SIZE, 10);
    const items = Array.from({ length: 23 }, (_, idx) => ({ id: idx + 1 }));

    const page1 = paginateTickets(items, 1);
    assert.equal(page1.items.length, 10);
    assert.equal(page1.totalPages, 3);
    assert.equal(page1.startIndex, 1);
    assert.equal(page1.endIndex, 10);

    const page3 = paginateTickets(items, 99);
    assert.equal(page3.page, 3);
    assert.equal(page3.items.length, 3);
    assert.equal(page3.startIndex, 21);
    assert.equal(page3.endIndex, 23);

    const empty = paginateTickets([], 2);
    assert.equal(empty.page, 1);
    assert.equal(empty.totalPages, 1);
    assert.equal(empty.startIndex, 0);
    assert.equal(empty.endIndex, 0);
  });
});
