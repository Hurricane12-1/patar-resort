import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { BAN_THRESHOLD, strikesSinceFloor, reachesBanThreshold } from '../src/lib/bookingBans.js';

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 10, 1);

describe('booking strikes', () => {
  test('the ban threshold is three strikes', () => {
    assert.equal(BAN_THRESHOLD, 3);
    assert.equal(reachesBanThreshold(2), false);
    assert.equal(reachesBanThreshold(3), true);
    assert.equal(reachesBanThreshold(4), true);
  });

  test('counts every strike when the account was never banned', () => {
    assert.equal(strikesSinceFloor([T0, T0 + DAY, T0 + 2 * DAY]), 3);
    assert.equal(strikesSinceFloor([]), 0);
  });

  test('only strikes after the latest lift count', () => {
    const lift = T0 + 1.5 * DAY;
    assert.equal(strikesSinceFloor([T0, T0 + DAY, T0 + 2 * DAY, T0 + 3 * DAY], lift), 2);
  });

  test('a lifted ban starts the count from zero: one new strike is not enough to ban again', () => {
    const lift = T0 + 5 * DAY;
    const afterLift = [T0 + 6 * DAY];
    assert.equal(reachesBanThreshold(strikesSinceFloor([T0, T0 + DAY, T0 + 2 * DAY, ...afterLift], lift)), false);
  });

  test('three new strikes after a lift ban the account again', () => {
    const lift = T0 + 5 * DAY;
    const afterLift = [T0 + 6 * DAY, T0 + 7 * DAY, T0 + 8 * DAY];
    assert.equal(reachesBanThreshold(strikesSinceFloor([T0, T0 + DAY, T0 + 2 * DAY, ...afterLift], lift)), true);
  });

  test('an expired booking that is exactly at the lift time is not counted again', () => {
    assert.equal(strikesSinceFloor([T0], T0), 0);
  });
});
