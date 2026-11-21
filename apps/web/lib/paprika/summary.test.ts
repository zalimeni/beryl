import { describe, expect, it } from 'vitest';
import {
  addBatchResult,
  emptyTotals,
  headline,
  outcomePose,
  progressText,
  summaryLines,
} from './summary';

describe('addBatchResult', () => {
  it('adds each batch to the totals', () => {
    let totals = emptyTotals(30);
    totals = addBatchResult(
      totals,
      { imported: 8, skipped: 1, failed: 1, needCheck: 3, withWarnings: 0 },
      10,
    );
    totals = addBatchResult(
      totals,
      { imported: 9, skipped: 0, failed: 0, needCheck: 2, withWarnings: 0 },
      9,
    );
    expect(totals).toEqual({
      total: 30,
      processed: 19,
      imported: 17,
      skipped: 1,
      failed: 1,
      needCheck: 5,
      withWarnings: 0,
    });
  });

  it('never counts more processed than the file holds', () => {
    const totals = addBatchResult(
      emptyTotals(5),
      { imported: 5, skipped: 0, failed: 0, needCheck: 0, withWarnings: 0 },
      99,
    );
    expect(totals.processed).toBe(5);
  });

  it('does not change the totals it is given', () => {
    const start = emptyTotals(3);
    addBatchResult(start, { imported: 1, skipped: 0, failed: 0, needCheck: 0, withWarnings: 0 }, 1);
    expect(start.imported).toBe(0);
  });
});

describe('progressText', () => {
  it('reads like the screen', () => {
    expect(progressText(40, 312)).toBe('Importing 40 of 312');
  });
});

describe('summaryLines', () => {
  it.each([
    [
      { imported: 1, skipped: 0, failed: 0, needCheck: 0, withWarnings: 0, processed: 1 },
      ['Imported 1 recipe.'],
    ],
    [
      { imported: 280, skipped: 25, failed: 7, needCheck: 12, withWarnings: 0, processed: 312 },
      [
        'Imported 280 recipes.',
        'Skipped 25 already saved (duplicates).',
        '7 recipes did not import. They are in the To fix list.',
        '12 recipes imported with ingredient lines to check.',
      ],
    ],
    [
      { imported: 0, skipped: 1, failed: 1, needCheck: 1, withWarnings: 0, processed: 2 },
      [
        'Imported 0 recipes.',
        'Skipped 1 already saved (a duplicate).',
        '1 recipe did not import. They are in the To fix list.',
        '1 recipe imported with ingredient lines to check.',
      ],
    ],
    [
      { imported: 6, skipped: 0, failed: 0, needCheck: 0, withWarnings: 2, processed: 6 },
      ['Imported 6 recipes.', '2 recipes had warnings, such as no readable time.'],
    ],
    [
      { imported: 2, skipped: 0, failed: 0, needCheck: 1, withWarnings: 1, processed: 2 },
      [
        'Imported 2 recipes.',
        '1 recipe imported with ingredient lines to check.',
        '1 recipe had warnings, such as no readable time.',
      ],
    ],
    [
      {
        imported: 4,
        skipped: 0,
        failed: 0,
        needCheck: 0,
        withWarnings: 0,
        processed: 4,
        total: 10,
      },
      ['Imported 4 recipes.', '6 recipes in the file were not reached.'],
    ],
  ])('%j', (partial, expected) => {
    expect(summaryLines({ ...emptyTotals(partial.processed), ...partial })).toEqual(expected);
  });
});

describe('headline', () => {
  it('has a line for every outcome', () => {
    for (const outcome of ['done', 'cancelled', 'interrupted'] as const) {
      expect(headline(outcome).length).toBeGreaterThan(10);
    }
  });
});

describe('outcomePose', () => {
  it.each([
    ['done', 0, 'thumbs-up'],
    ['done', 2, 'worried'],
    ['interrupted', 0, 'worried'],
    ['cancelled', 0, null],
    ['cancelled', 3, 'worried'],
  ] as const)('%s with %i failed gives %s', (outcome, failed, expected) => {
    expect(outcomePose(outcome, failed)).toBe(expected);
  });
});
