import { checkedAgo } from '@beryl/core';
import { describe, expect, it } from 'vitest';
import { latestChecks, parseStockAnswer, stockNote, stockTick } from './review-stock-input';

const ID = '20000000-0000-4000-8000-000000000001';

describe('parseStockAnswer', () => {
  it.each([
    ['have it', { canonicalIngredientId: ID, have: true }, true],
    ['need it', { canonicalIngredientId: ID, have: false }, true],
    ['an upper case id', { canonicalIngredientId: ID.toUpperCase(), have: true }, true],
    ['null', null, false],
    ['an array', [], false],
    ['a string', 'x', false],
    ['no id', { have: true }, false],
    ['a bad id', { canonicalIngredientId: 'cumin', have: true }, false],
    ['have as a string', { canonicalIngredientId: ID, have: 'true' }, false],
    ['no have', { canonicalIngredientId: ID }, false],
  ])('%s: ok is %s', (_name, raw, ok) => {
    expect(parseStockAnswer(raw).ok).toBe(ok);
  });

  it('lower-cases the id', () => {
    expect(parseStockAnswer({ canonicalIngredientId: ID.toUpperCase(), have: false })).toEqual({
      ok: true,
      value: { canonicalIngredientId: ID, have: false },
    });
  });
});

describe('latestChecks', () => {
  const row = (id: string, have: boolean, checked_at: string) => ({
    canonical_ingredient_id: id,
    have,
    checked_at,
  });

  it.each([
    [
      'newest first',
      [row('a', true, '2026-11-25T09:00:00Z'), row('a', false, '2026-11-20T09:00:00Z')],
      { a: { have: true, checkedAt: '2026-11-25T09:00:00Z' } },
    ],
    [
      'oldest first',
      [row('a', false, '2026-11-20T09:00:00Z'), row('a', true, '2026-11-25T09:00:00Z')],
      { a: { have: true, checkedAt: '2026-11-25T09:00:00Z' } },
    ],
    [
      'two ingredients',
      [row('a', true, '2026-11-25T09:00:00Z'), row('b', false, '2026-11-24T09:00:00Z')],
      {
        a: { have: true, checkedAt: '2026-11-25T09:00:00Z' },
        b: { have: false, checkedAt: '2026-11-24T09:00:00Z' },
      },
    ],
    ['a bad time is skipped', [row('a', true, 'nope')], {}],
    ['no rows', [], {}],
  ])('%s', (_name, rows, expected) => {
    expect({ ...latestChecks(rows) }).toEqual(expected);
  });
});

describe('stockNote and stockTick', () => {
  it.each([
    [{ status: 'ask' }, null, undefined],
    [{ status: 'answered', have: true, daysAgo: 3 }, 'Have it, checked 3 days ago.', false],
    [{ status: 'answered', have: false, daysAgo: 0 }, 'Need it, checked today.', true],
    [{ status: 'answered', have: true, daysAgo: 1 }, 'Have it, checked yesterday.', false],
  ] as const)('%j', (state, note, tick) => {
    expect(stockNote(state, checkedAgo)).toBe(note);
    expect(stockTick(state)).toBe(tick);
  });
});
