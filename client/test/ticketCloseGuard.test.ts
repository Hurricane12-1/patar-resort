import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CLOSE_COUNTDOWN_SECONDS,
  extractClosureComment,
  validateCloseReason,
} from '../src/lib/ticketCloseGuard.ts';

describe('ticketCloseGuard', () => {
  test('uses a 5-second safeguard countdown before closing', () => {
    assert.equal(CLOSE_COUNTDOWN_SECONDS, 5);
  });

  test('rejects blank or too-short closing comments and trims valid reasons', () => {
    assert.equal(validateCloseReason('').valid, false);
    assert.equal(validateCloseReason('  ').valid, false);
    assert.equal(validateCloseReason('ok').valid, false);

    const ok = validateCloseReason('  Guest requested cancellation via Viber.  ');
    assert.deepEqual(ok, {
      valid: true,
      trimmed: 'Guest requested cancellation via Viber.',
      error: null,
    });
  });

  test('extracts the closing reason from the latest closed trace event or fallback note', () => {
    const events = [
      { action: 'filed', note: 'Original issue' },
      { action: 'resolved', note: 'Initial reply' },
      { action: 'closed', note: 'Confirmed guest checked in smoothly.' },
    ];
    assert.equal(
      extractClosureComment({ status: 'closed', resolution_note: 'Initial reply' }, events),
      'Confirmed guest checked in smoothly.'
    );

    assert.equal(
      extractClosureComment({ status: 'closed', resolution_note: 'Duplicate filing' }, []),
      'Duplicate filing'
    );

    assert.equal(
      extractClosureComment({ status: 'open', resolution_note: 'Pending' }, []),
      null
    );
  });
});
