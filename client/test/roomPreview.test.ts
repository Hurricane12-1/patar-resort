import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { PREVIEW_WIDTH, previewPlacement } from '../src/lib/roomPreview.ts';

const VIEWPORT = 1280;
const HALF = PREVIEW_WIDTH / 2;

describe('previewPlacement', () => {
  test('sits above a card that has room above it, centred on the card', () => {
    const placement = previewPlacement({ top: 500, bottom: 708, left: 400, width: 300 }, VIEWPORT);
    assert.deepEqual(placement, { left: 550, top: 490, above: true });
  });

  test('drops below a card near the top of the screen', () => {
    const placement = previewPlacement({ top: 120, bottom: 328, left: 400, width: 300 }, VIEWPORT);
    assert.deepEqual(placement, { left: 550, top: 338, above: false });
  });

  test('keeps the preview inside the left edge', () => {
    const placement = previewPlacement({ top: 500, bottom: 708, left: 0, width: 120 }, VIEWPORT);
    assert.equal(placement.left, 16 + HALF);
  });

  test('keeps the preview inside the right edge', () => {
    const placement = previewPlacement({ top: 500, bottom: 708, left: 1100, width: 300 }, VIEWPORT);
    assert.equal(placement.left, VIEWPORT - 16 - HALF);
  });
});
