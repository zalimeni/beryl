import { describe, expect, it } from 'vitest';
import { byDaySlotTitle, type Sortable } from './order';

const row = (over: Partial<Sortable> & { recipeTitle: string }): Sortable => ({
  plannedOn: '2026-11-20',
  slot: 'weeknight_meal',
  recipeId: 'r',
  courses: ['main'],
  mealId: null,
  ...over,
});

describe('byDaySlotTitle', () => {
  it.each([
    [
      'a note after a recipe in the same kind, whatever the title',
      [row({ recipeTitle: '', recipeId: null }), row({ recipeTitle: 'Zucchini bake' })],
      ['Zucchini bake', ''],
    ],
    [
      'kinds keep their order, notes last within each',
      [
        row({ recipeTitle: '', recipeId: null, slot: 'weeknight_meal' }),
        row({ recipeTitle: 'Soup', slot: 'frozen' }),
        row({ recipeTitle: 'Stew', slot: 'weeknight_meal' }),
        row({ recipeTitle: '', recipeId: null, slot: 'frozen' }),
      ],
      ['Stew', '', 'Soup', ''],
    ],
    ['recipes by title', [row({ recipeTitle: 'B' }), row({ recipeTitle: 'A' })], ['A', 'B']],
    [
      'days first',
      [
        row({ recipeTitle: 'A', plannedOn: '2026-11-21' }),
        row({ recipeTitle: '', recipeId: null }),
      ],
      ['', 'A'],
    ],
  ])('%s', (_name, rows, expected) => {
    expect([...rows].sort(byDaySlotTitle).map((r) => r.recipeTitle)).toEqual(expected);
  });
});
