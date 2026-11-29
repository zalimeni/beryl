// The batch to start from when a planned meal is swapped for another recipe. Pure.

import { BATCHES } from '../ingredients/scale';

/** A servings count that can be used in the sum: a positive, finite number. */
function usable(servings: number | null | undefined): servings is number {
  return typeof servings === 'number' && Number.isFinite(servings) && servings > 0;
}

/**
 * The batch to offer for the new recipe of a swapped meal.
 *
 * When both recipes have servings, the smallest batch (½, 1, 2, 3, or 4) that
 * makes at least as many servings as before: `batch × oldServings ÷
 * newServings`, rounded up to a batch value and capped at 4. Otherwise the
 * batch stays as it was.
 */
export function swapBatch(input: {
  readonly batch: number;
  readonly oldServings: number | null | undefined;
  readonly newServings: number | null | undefined;
}): number {
  const { batch, oldServings, newServings } = input;
  if (!usable(oldServings) || !usable(newServings)) return batch;
  const needed = (batch * oldServings) / newServings;
  // A tiny allowance keeps 2 × 6 ÷ 4 style sums from rounding up on float noise.
  const chip = BATCHES.find((choice) => choice >= needed - 1e-9);
  return chip ?? BATCHES[BATCHES.length - 1]!;
}
