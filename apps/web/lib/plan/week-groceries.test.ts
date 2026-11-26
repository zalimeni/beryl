import { describe, expect, it } from 'vitest';
import { weekGroceriesHref, weekRecipes, type WeekEntry } from './week-groceries';

const e = (
  id: string,
  recipeId: string | null,
  mealId: string | null = null,
  cookedId: string | null = null,
): WeekEntry => ({ id, mealId, recipeId, cookedId });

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
  ])('%s', (_name, entries, limit, expected) => {
    expect(weekRecipes(entries, limit)).toEqual(expected);
  });
});

describe('weekGroceriesHref', () => {
  it.each([
    [[], null],
    [[e('m1', 'a', null, 'c1')], null],
    [[e('m1', 'a'), e('x1', 'b', 'm1')], '/groceries/review?recipes=a,b'],
  ])('%j', (entries, expected) => {
    expect(weekGroceriesHref(entries)).toBe(expected);
  });
});
