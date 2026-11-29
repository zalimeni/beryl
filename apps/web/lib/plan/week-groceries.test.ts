import { describe, expect, it } from 'vitest';
import {
  reviewHref,
  weekBasketEntries,
  weekBatches,
  weekGroceriesHref,
  weekRecipes,
  type WeekEntry,
} from './week-groceries';

const TODAY = '2026-11-25';

const e = (
  id: string,
  recipeId: string | null,
  mealId: string | null = null,
  cookedId: string | null = null,
  batch?: number,
  slot: WeekEntry['slot'] = 'weeknight_meal',
  plannedOn = TODAY,
): WeekEntry => ({
  id,
  mealId,
  recipeId,
  cookedId,
  slot,
  plannedOn,
  ...(batch === undefined ? {} : { batch }),
});

describe('weekRecipes', () => {
  it.each([
    ['empty week', [], 5, { ids: [], truncated: false }],
    ['one meal', [e('m1', 'a')], 5, { ids: ['a'], truncated: false }],
    [
      'main and extras',
      [e('m1', 'a'), e('x1', 'b', 'm1'), e('x2', 'c', 'm1')],
      5,
      { ids: ['a', 'b', 'c'], truncated: false },
    ],
    [
      'cooked meal skipped with its extras',
      [e('m1', 'a', null, 'c1'), e('x1', 'b', 'm1'), e('m2', 'd')],
      5,
      { ids: ['d'], truncated: false },
    ],
    [
      'duplicates once, first place kept',
      [e('m1', 'a'), e('m2', 'b'), e('m3', 'a'), e('x1', 'b', 'm3')],
      5,
      { ids: ['a', 'b'], truncated: false },
    ],
    [
      'over the limit keeps the first',
      [e('m1', 'a'), e('m2', 'b'), e('m3', 'c')],
      2,
      { ids: ['a', 'b'], truncated: true },
    ],
    ['a note has no recipe', [e('m1', null), e('m2', 'a')], 5, { ids: ['a'], truncated: false }],
    ['at the limit', [e('m1', 'a'), e('m2', 'b')], 2, { ids: ['a', 'b'], truncated: false }],
    [
      'frozen skipped with its extras',
      [e('m1', 'a', null, null, undefined, 'frozen'), e('x1', 'b', 'm1'), e('m2', 'd')],
      5,
      { ids: ['d'], truncated: false },
    ],
    [
      'leftovers skipped with its extras',
      [e('m1', 'a', null, null, undefined, 'leftovers'), e('x1', 'b', 'm1'), e('m2', 'd')],
      5,
      { ids: ['d'], truncated: false },
    ],
    [
      'a past uncooked day skipped with its extras',
      [e('m1', 'a', null, null, undefined, 'weeknight_meal', '2026-11-24'), e('x1', 'b', 'm1')],
      5,
      { ids: [], truncated: false },
    ],
    [
      'today and later days are kept',
      [
        e('m1', 'a', null, null, undefined, 'weeknight_meal', TODAY),
        e('m2', 'b', null, null, undefined, 'prep_session', '2026-11-27'),
      ],
      5,
      { ids: ['a', 'b'], truncated: false },
    ],
    [
      'a prep session is kept',
      [e('m1', 'a', null, null, undefined, 'prep_session')],
      5,
      { ids: ['a'], truncated: false },
    ],
    [
      'a recipe also in a skipped meal still counts from a normal one',
      [e('m1', 'a', null, null, undefined, 'frozen'), e('m2', 'a')],
      5,
      { ids: ['a'], truncated: false },
    ],
  ])('%s', (_name, entries, limit, expected) => {
    expect(weekRecipes(entries, TODAY, limit)).toEqual(expected);
  });
});

describe('weekGroceriesHref', () => {
  it.each([
    [[], null],
    [[e('m1', 'a', null, 'c1')], null],
    [[e('m1', 'a'), e('x1', 'b', 'm1')], '/groceries/review?recipes=a,b'],
    [[e('m1', 'a', null, null, undefined, 'frozen')], null],
    [[e('m1', 'a', null, null, undefined, 'leftovers')], null],
    [[e('m1', 'a', null, null, undefined, 'weeknight_meal', '2026-11-20')], null],
  ])('%j', (entries, expected) => {
    expect(weekGroceriesHref(entries, TODAY)).toBe(expected);
  });
});

describe('batches in the week', () => {
  it.each([
    ['none', [e('m1', 'a'), e('m2', 'b')], {}],
    ['one batched meal', [e('m1', 'a', null, null, 2), e('m2', 'b')], { a: 2 }],
    [
      'an extra at its main batch',
      [e('m1', 'a', null, null, 3), e('x1', 'b', 'm1', null, 3)],
      { a: 3, b: 3 },
    ],
    ['half is kept', [e('m1', 'a', null, null, 0.5)], { a: 0.5 }],
    [
      'a recipe planned twice takes the larger batch',
      [e('m1', 'a', null, null, 2), e('m2', 'a', null, null, 4)],
      { a: 4 },
    ],
    ['a cooked meal is left out', [e('m1', 'a', null, 'c1', 2)], {}],
    [
      'a frozen meal is left out',
      [e('m1', 'a', null, null, 1, 'frozen'), e('m2', 'b', null, null, 2)],
      { b: 2 },
    ],
    ['a leftovers meal is left out', [e('m1', 'a', null, null, 1, 'leftovers')], {}],
    ['a past meal is left out', [e('m1', 'a', null, null, 2, 'weeknight_meal', '2026-11-01')], {}],
    [
      'a past meal does not raise the batch of a later one',
      [e('m1', 'a', null, null, 4, 'weeknight_meal', '2026-11-01'), e('m2', 'a', null, null, 2)],
      { a: 2 },
    ],
  ])('%s', (_name, entries, expected) => {
    expect(weekBatches(entries, ['a', 'b'], TODAY)).toEqual(expected);
  });

  it('puts the batches on the review address', () => {
    expect(weekGroceriesHref([e('m1', 'a', null, null, 2), e('m2', 'b')], TODAY)).toBe(
      '/groceries/review?recipes=a,b&batch=a:2',
    );
  });

  it('adds nothing at batch 1', () => {
    expect(reviewHref(['a'], {})).toBe('/groceries/review?recipes=a');
    expect(reviewHref(['a'], { a: 1 })).toBe('/groceries/review?recipes=a');
  });
});

describe('weekBasketEntries', () => {
  it('gives each recipe its batch, or 1', () => {
    expect(weekBasketEntries(['a', 'b'], { a: 2 })).toEqual([
      { recipeId: 'a', batch: 2 },
      { recipeId: 'b', batch: 1 },
    ]);
  });
});
