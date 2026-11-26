import { describe, expect, it } from 'vitest';
import { canUndo, confirmLine, runCounts, runTitle, undoneLine } from './format';

describe('runTitle', () => {
  it.each([
    [{ source: 'paprika', label: null }, 'Paprika file'],
    [{ source: 'link', label: 'example.com' }, 'Link: example.com'],
    [{ source: 'shared', label: null }, 'Shared link'],
    [{ source: 'instagram', label: null }, 'Instagram collection'],
  ] as const)('%j', (run, expected) => {
    expect(runTitle(run)).toBe(expected);
  });
});

describe('runCounts', () => {
  it.each([
    [{ created: 1, replaced: 0 }, ['1 recipe added']],
    [{ created: 12, replaced: 3 }, ['12 recipes added', '3 recipes replaced, cannot be undone']],
    [{ created: 0, replaced: 1 }, ['1 recipe replaced, cannot be undone']],
    [{ created: 0, replaced: 0 }, ['Nothing was saved']],
  ])('%j', (run, expected) => {
    expect(runCounts(run)).toEqual(expected);
  });
});

describe('canUndo', () => {
  it.each([
    [0, false],
    [2, true],
  ])('%i created recipes left: %s', (createdLeft, expected) => {
    expect(canUndo({ createdLeft })).toBe(expected);
  });
});

describe('undoneLine', () => {
  const base = { undoneAt: '2026-11-26T10:00:00Z', removedIngredients: 0 };
  it.each([
    [{ undoneAt: null, removedCount: null, keptCount: null, removedIngredients: null }, null],
    [{ ...base, removedCount: 9, keptCount: 0 }, 'Undone: 9 recipes removed'],
    [
      { ...base, removedCount: 1, keptCount: 2, removedIngredients: 1 },
      'Undone: 1 recipe removed, 2 kept because they changed, 1 ingredient removed',
    ],
  ])('%j', (run, expected) => {
    expect(undoneLine(run)).toBe(expected);
  });
});

describe('confirmLine', () => {
  it.each([
    [{ delete: 1, plan_entries: 0, cooked_meals: 0, ingredients: 0 }, 'This deletes 1 recipe.'],
    [
      { delete: 4, plan_entries: 2, cooked_meals: 1, ingredients: 3 },
      'This deletes 4 recipes, 2 planned meals, 1 cooked meal, 3 catalog ingredients.',
    ],
  ])('%j', (preview, expected) => {
    expect(confirmLine(preview)).toBe(expected);
  });
});
