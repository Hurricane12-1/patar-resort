import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  filterReservationActionGroups,
  findTypeaheadIndex,
  getMenuKeyIndex,
  getMenuPlacement,
  getReservationActionGroups,
} from '../src/lib/reservationActionsMenu.ts';

const allItems = (status?: string | null, paymentStatus?: string | null) =>
  getReservationActionGroups({ status, paymentStatus }).flatMap((group) => group.items);

describe('getReservationActionGroups', () => {
  test('lists the 15 actions in the agreed order with destructive actions last', () => {
    const groups = getReservationActionGroups({ status: 'confirmed', paymentStatus: 'paid' });
    assert.deepEqual(groups.map((group) => group.id), ['routine', 'status', 'refund', 'destructive']);
    assert.deepEqual(groups.map((group) => group.items.length), [4, 7, 2, 2]);
    assert.deepEqual(
      allItems().map((item) => item.label),
      [
        'View details',
        'Edit Reservation',
        'Receipt & Folio',
        'Status Timeline',
        'Check-in',
        'Check-out',
        'Confirm',
        'Mark Pending',
        'Put On Hold',
        'Mark Under Maintenance',
        'Mark No-Show',
        'Request Refund',
        'Confirm Refund',
        'Cancel',
        'Remove Permanently',
      ],
    );
  });

  test('marks only the destructive actions as danger', () => {
    const dangerKeys = allItems().filter((item) => item.danger).map((item) => item.key);
    assert.deepEqual(dangerKeys, ['cancelled', 'remove']);
  });

  test('says the permanent removal cannot be undone', () => {
    const remove = allItems().find((item) => item.key === 'remove');
    assert.equal(remove?.note, 'Cannot be undone. You will be asked to confirm first.');
  });

  test('tags the current status as Active and leaves the others untagged', () => {
    const tagged = allItems('checked_in').filter((item) => item.suffix !== '');
    assert.deepEqual(tagged.map((item) => [item.key, item.suffix]), [['checked_in', ' (Active)']]);
  });

  test('tags a pending refund, a cancelled booking and the matching status only', () => {
    const tags = Object.fromEntries(
      allItems('cancelled', 'refund_pending')
        .filter((item) => item.suffix !== '')
        .map((item) => [item.key, item.suffix]),
    );
    assert.deepEqual(tags, { refund_confirm: ' (Pending)', cancelled: ' (Cancelled)' });
  });
});

describe('getMenuPlacement', () => {
  test('opens below the trigger when the whole list fits there', () => {
    const placement = getMenuPlacement(
      { top: 100, bottom: 144, left: 400, width: 240 },
      { width: 1280, height: 900 },
      660,
    );
    assert.deepEqual(placement, { side: 'below', top: 150, left: 400, width: 240, maxHeight: 660 });
  });

  test('flips above the trigger when there is no room below', () => {
    const placement = getMenuPlacement(
      { top: 600, bottom: 644, left: 400, width: 240 },
      { width: 1280, height: 800 },
      660,
    );
    assert.deepEqual(placement, { side: 'above', bottom: 206, left: 400, width: 240, maxHeight: 586 });
  });

  test('keeps a long list inside the screen when neither side fits it whole', () => {
    const placement = getMenuPlacement(
      { top: 300, bottom: 344, left: 100, width: 240 },
      { width: 390, height: 640 },
      660,
    );
    assert.equal(placement.side, 'above');
    assert.ok(placement.maxHeight <= 300 - 14, 'list must stay above the screen top');
    assert.ok(placement.maxHeight > 0);
  });

  test('matches the trigger width and stays inside the screen edges', () => {
    const placement = getMenuPlacement(
      { top: 200, bottom: 244, left: 300, width: 240 },
      { width: 360, height: 700 },
      300,
    );
    assert.equal(placement.width, 240);
    assert.equal(placement.left, 112);
    const leftEdge = getMenuPlacement(
      { top: 200, bottom: 244, left: -20, width: 240 },
      { width: 360, height: 700 },
      300,
    );
    assert.equal(leftEdge.left, 8);
  });
});

describe('getMenuKeyIndex', () => {
  test('moves down and up with wrap-around', () => {
    assert.equal(getMenuKeyIndex(-1, 'ArrowDown', 14), 0);
    assert.equal(getMenuKeyIndex(13, 'ArrowDown', 14), 0);
    assert.equal(getMenuKeyIndex(-1, 'ArrowUp', 14), 13);
    assert.equal(getMenuKeyIndex(0, 'ArrowUp', 14), 13);
    assert.equal(getMenuKeyIndex(4, 'ArrowUp', 14), 3);
  });

  test('jumps to the first and last item and ignores other keys', () => {
    assert.equal(getMenuKeyIndex(5, 'Home', 14), 0);
    assert.equal(getMenuKeyIndex(5, 'End', 14), 13);
    assert.equal(getMenuKeyIndex(5, 'Enter', 14), null);
    assert.equal(getMenuKeyIndex(0, 'ArrowDown', 0), null);
  });
});

describe('findTypeaheadIndex', () => {
  const labels = allItems().map((item) => item.label);

  test('cycles through the items that start with the typed letter', () => {
    assert.equal(findTypeaheadIndex(labels, -1, 'c'), 4);
    assert.equal(findTypeaheadIndex(labels, 4, 'c'), 5);
    assert.equal(findTypeaheadIndex(labels, 5, 'c'), 6);
    assert.equal(findTypeaheadIndex(labels, 6, 'c'), 12);
    assert.equal(findTypeaheadIndex(labels, 12, 'c'), 13);
    assert.equal(findTypeaheadIndex(labels, 13, 'c'), 4);
  });

  test('is case-insensitive and returns null when nothing matches', () => {
    assert.equal(findTypeaheadIndex(labels, 0, 'R'), 2);
    assert.equal(findTypeaheadIndex(labels, 2, 'r'), 11);
    assert.equal(findTypeaheadIndex(labels, 0, 'z'), null);
  });
});

describe('filterReservationActionGroups', () => {
  test('drops the excluded actions and the groups left empty', () => {
    const groups = getReservationActionGroups({ status: 'confirmed', paymentStatus: 'paid' });
    const kept = filterReservationActionGroups(groups, ['view', 'refund_request', 'refund_confirm']);
    assert.deepEqual(kept.map((group) => group.id), ['routine', 'status', 'destructive']);
    assert.equal(kept.flatMap((group) => group.items).some((item) => item.key === 'view'), false);
  });
});
