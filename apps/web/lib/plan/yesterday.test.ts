import { describe, expect, it } from 'vitest';
import { DIDNT_KEEP, addDidnt, parseDidnt, yesterdayUnmarked } from './yesterday';

const base = {
  id: 'a',
  plannedOn: '2026-11-28',
  mealId: null,
  recipeId: 'r1',
  slot: 'weeknight_meal',
  cookedId: null,
  recipeTitle: 'Stew',
};

describe('yesterdayUnmarked', () => {
  it.each([
    ['an unmarked weeknight meal', {}, true],
    ['an unmarked prep session', { slot: 'prep_session' }, true],
    ['an unmarked frozen meal with a recipe', { slot: 'frozen' }, true],
    ['a cooked meal', { cookedId: 'c1' }, false],
    ['leftovers', { slot: 'leftovers' }, false],
    ['a note', { recipeId: null }, false],
    ['a side', { mealId: 'm1' }, false],
    ['another day', { plannedOn: '2026-11-27' }, false],
    ['today', { plannedOn: '2026-11-29' }, false],
  ])('%s: asks is %s', (_name, patch, asks) => {
    expect(yesterdayUnmarked([{ ...base, ...patch }], '2026-11-28')).toHaveLength(asks ? 1 : 0);
  });

  it('keeps the order given', () => {
    const rows = [
      { ...base, id: 'b' },
      { ...base, id: 'a' },
    ];
    expect(yesterdayUnmarked(rows, '2026-11-28').map((r) => r.id)).toEqual(['b', 'a']);
  });
});

describe('parseDidnt', () => {
  it.each([
    [null, []],
    ['', []],
    ['not json', []],
    ['{"a":1}', []],
    ['["a",1,"b"]', ['a', 'b']],
  ])('reads %j', (raw, expected) => {
    expect(parseDidnt(raw)).toEqual(expected);
  });
});

describe('addDidnt', () => {
  it('adds once and keeps the newest', () => {
    expect(addDidnt(['a'], 'a')).toEqual(['a']);
    expect(addDidnt(['a', 'b'], 'a')).toEqual(['b', 'a']);
    const many = Array.from({ length: DIDNT_KEEP }, (_, i) => `id${i}`);
    const next = addDidnt(many, 'new');
    expect(next).toHaveLength(DIDNT_KEEP);
    expect(next.at(-1)).toBe('new');
    expect(next).not.toContain('id0');
  });
});
