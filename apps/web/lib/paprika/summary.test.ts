import { describe, expect, it } from 'vitest';
import {
  addBatchResult,
  emptyTotals,
  headline,
  outcomePose,
  progressText,
  summaryLines,
  type BatchResult,
} from './summary';

const result = (over: Partial<BatchResult> = {}): BatchResult => ({
  imported: 0,
  replaced: 0,
  unchanged: 0,
  kept: 0,
  skipped: 0,
  failed: 0,
  needCheck: 0,
  withWarnings: 0,
  ...over,
});

describe('addBatchResult', () => {
  it('adds each batch to the totals', () => {
    let totals = emptyTotals(30);
    totals = addBatchResult(
      totals,
      result({ imported: 6, replaced: 2, kept: 1, skipped: 1, failed: 1, needCheck: 3 }),
      10,
    );
    totals = addBatchResult(totals, result({ imported: 7, replaced: 1, kept: 1, needCheck: 2 }), 9);
    expect(totals).toEqual({
      total: 30,
      processed: 19,
      imported: 13,
      replaced: 3,
      unchanged: 0,
      kept: 2,
      skipped: 1,
      failed: 1,
      needCheck: 5,
      withWarnings: 0,
      photosAdded: 0,
      photosFailed: 0,
    });
  });

  it('never counts more processed than the file holds', () => {
    const totals = addBatchResult(emptyTotals(5), result({ imported: 5 }), 99);
    expect(totals.processed).toBe(5);
  });

  it('does not change the totals it is given', () => {
    const start = emptyTotals(3);
    addBatchResult(start, result({ imported: 1 }), 1);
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
    [{ imported: 1, processed: 1 }, ['New: 1 recipe.']],
    [{ unchanged: 2, processed: 2 }, ['New: 0 recipes.', 'Already up to date: 2 recipes.']],
    [
      {
        imported: 200,
        replaced: 60,
        kept: 12,
        skipped: 25,
        failed: 7,
        needCheck: 12,
        processed: 304,
      },
      [
        'New: 200 recipes.',
        'Replaced from the file: 60 recipes.',
        'Kept, because you edited them: 12 recipes.',
        'Skipped 25 repeated in the file, or matching more than one saved recipe.',
        '7 recipes did not import. They are in the To fix list.',
        '12 recipes imported with ingredient lines to check.',
      ],
    ],
    [
      { imported: 0, kept: 1, failed: 1, needCheck: 1, processed: 2 },
      [
        'New: 0 recipes.',
        'Kept, because you edited it: 1 recipe.',
        '1 recipe did not import. They are in the To fix list.',
        '1 recipe imported with ingredient lines to check.',
      ],
    ],
    [
      { imported: 6, withWarnings: 2, processed: 6 },
      ['New: 6 recipes.', '2 recipes had warnings, such as no readable time.'],
    ],
    [
      { imported: 3, photosAdded: 2, photosFailed: 1, processed: 3 },
      ['New: 3 recipes.', '2 pictures added.', '1 picture could not be added.'],
    ],
    [
      { imported: 4, processed: 4, total: 10 },
      ['New: 4 recipes.', '6 recipes in the file were not reached.'],
    ],
  ])('%j', (partial, expected) => {
    const base = emptyTotals(partial.processed);
    expect(summaryLines({ ...base, ...partial })).toEqual(expected);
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
