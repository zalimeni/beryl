import { describe, expect, it } from 'vitest';
import { swapBatch } from './swap-batch';

describe('swapBatch', () => {
  it.each([
    // [name, batch, old servings, new servings, expected]
    ['same servings keeps the batch', 1, 4, 4, 1],
    ['same servings keeps ×2', 2, 4, 4, 2],
    ['new recipe serves more: smaller batch', 2, 4, 8, 1],
    ['new recipe serves more: half batch', 1, 4, 8, 0.5],
    ['new recipe serves a lot more: still ½ at the least', 0.5, 2, 20, 0.5],
    ['new recipe serves fewer: rounds up to ×2', 1, 4, 3, 2],
    ['exactly ×3 needed', 1, 6, 2, 3],
    ['exactly ×4 needed', 1, 8, 2, 4],
    ['rounds up between chips (needed 2.5)', 1, 5, 2, 3],
    ['rounds up between chips (needed 3.3)', 1, 10, 3, 4],
    ['rounds up from just over ½', 1, 5, 9, 1],
    ['needs more than ×4: capped at ×4', 2, 8, 2, 4],
    ['float noise does not round up', 3, 2, 6, 1],
    ['½ batch of a big recipe', 0.5, 8, 4, 1],
  ])('both known: %s', (_name, batch, oldServings, newServings, expected) => {
    expect(swapBatch({ batch, oldServings, newServings })).toBe(expected);
  });

  it.each([
    ['old unknown', 2, null, 4],
    ['new unknown', 2, 4, null],
    ['both unknown', 3, null, null],
    ['old undefined', 2, undefined, 4],
    ['old zero', 2, 0, 4],
    ['new zero', 2, 4, 0],
    ['old negative', 2, -1, 4],
    ['old not finite', 2, Number.NaN, 4],
  ])('one or both unknown keeps the batch: %s', (_name, batch, oldServings, newServings) => {
    expect(swapBatch({ batch, oldServings, newServings })).toBe(batch);
  });
});
