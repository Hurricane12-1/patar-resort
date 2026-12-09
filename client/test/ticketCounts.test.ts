import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { countOpenTickets, summarizeTicketCounts } from '../src/lib/ticketCounts.ts';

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
});
