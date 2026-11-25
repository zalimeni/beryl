import { describe, expect, it } from 'vitest';
import { cookedRowsFor, undoFilter } from './rows';

const planned = (id: string, cookedId: string | null = null) => ({
  id,
  recipeId: `recipe-${id}`,
  cookedId,
});

describe('cookedRowsFor', () => {
  it.each([
    ['a main alone', planned('m'), [], ['m']],
    ['a main with extras', planned('m'), [planned('s'), planned('d')], ['m', 's', 'd']],
    ['a cooked extra is left out', planned('m'), [planned('s', 'c1'), planned('d')], ['m', 'd']],
    ['a cooked main is left out', planned('m', 'c0'), [planned('s')], ['s']],
  ])('%s', (_name, main, extras, expected) => {
    const rows = cookedRowsFor(main, extras, '2026-11-18');
    expect(rows.map((r) => r.plan_entry_id)).toEqual(expected);
    expect(rows.every((r) => r.cooked_on === '2026-11-18')).toBe(true);
    expect(rows.map((r) => r.recipe_id)).toEqual(expected.map((id) => `recipe-${id}`));
  });
});

describe('undoFilter', () => {
  it.each([
    ['no extras', 'c1', [], 'id.eq.c1'],
    ['one extra', 'c1', ['a'], 'id.eq.c1,plan_entry_id.in.(a)'],
    ['two extras', 'c1', ['a', 'b'], 'id.eq.c1,plan_entry_id.in.(a,b)'],
  ])('%s', (_name, cookedId, extras, expected) => {
    expect(undoFilter(cookedId, extras)).toBe(expected);
  });
});
