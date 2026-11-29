import { checkedAgo, stockView, type StockInputs } from '@beryl/core';
import { describe, expect, it } from 'vitest';
import {
  latestChecks,
  parseStockAnswer,
  parseStockLasts,
  stockLevelFor,
  stockNote,
  usesSince,
  type CatalogFacts,
} from './review-stock-input';

const ID = '20000000-0000-4000-8000-000000000001';

describe('parseStockAnswer', () => {
  it.each([
    ['plenty', { canonicalIngredientId: ID, level: 'plenty' }, true],
    ['out', { canonicalIngredientId: ID, level: 'out' }, true],
    ['an upper case id', { canonicalIngredientId: ID.toUpperCase(), level: 'low' }, true],
    ['null', null, false],
    ['an array', [], false],
    ['a string', 'x', false],
    ['no id', { level: 'some' }, false],
    ['a bad id', { canonicalIngredientId: 'cumin', level: 'some' }, false],
    ['a bad level', { canonicalIngredientId: ID, level: 'lots' }, false],
    ['the old have', { canonicalIngredientId: ID, have: true }, false],
    ['no level', { canonicalIngredientId: ID }, false],
  ])('%s: ok is %s', (_name, raw, ok) => {
    expect(parseStockAnswer(raw).ok).toBe(ok);
  });

  it('lower-cases the id', () => {
    expect(parseStockAnswer({ canonicalIngredientId: ID.toUpperCase(), level: 'out' })).toEqual({
      ok: true,
      value: { canonicalIngredientId: ID, level: 'out' },
    });
  });
});

describe('parseStockLasts', () => {
  it.each([
    ['fast', { canonicalIngredientId: ID, lasts: 'fast' }, true],
    ['slow', { canonicalIngredientId: ID, lasts: 'slow' }, true],
    ['a bad value', { canonicalIngredientId: ID, lasts: 'quick' }, false],
    ['a bad id', { canonicalIngredientId: 'x', lasts: 'fast' }, false],
    ['null', null, false],
  ])('%s: ok is %s', (_name, raw, ok) => {
    expect(parseStockLasts(raw).ok).toBe(ok);
  });
});

describe('latestChecks', () => {
  const row = (id: string, level: 'some' | 'out', checked_at: string) => ({
    canonical_ingredient_id: id,
    level,
    checked_at,
  });

  it.each([
    [
      'newest first',
      [row('a', 'some', '2026-11-25T09:00:00Z'), row('a', 'out', '2026-11-20T09:00:00Z')],
      { a: { level: 'some', checkedAt: '2026-11-25T09:00:00Z' } },
    ],
    [
      'oldest first',
      [row('a', 'out', '2026-11-20T09:00:00Z'), row('a', 'some', '2026-11-25T09:00:00Z')],
      { a: { level: 'some', checkedAt: '2026-11-25T09:00:00Z' } },
    ],
    ['a bad time is skipped', [row('a', 'some', 'nope')], {}],
    ['no rows', [], {}],
  ])('%s', (_name, rows, expected) => {
    expect(latestChecks(rows)).toEqual(expected);
  });

  it.each([
    ['rows', [row('a', 'some', '2026-11-25T09:00:00Z')]],
    ['no rows', []],
  ])('is a plain object that crosses to the client, %s (#437)', (_n, rows) => {
    const out = latestChecks(rows);
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
    expect(JSON.parse(JSON.stringify(out))).toEqual(out);
  });
});

describe('usesSince', () => {
  const cumin: CatalogFacts = { name: 'cumin', buyAs: 'pantry', lasts: 'normal' };
  const salt: CatalogFacts = { name: 'salt', buyAs: 'pantry', lasts: 'normal' };
  const checks = {
    c: { level: 'some' as const, checkedAt: '2026-11-25T09:00:00Z' },
    s: { level: 'some' as const, checkedAt: '2026-11-25T09:00:00Z' },
  };
  const line = (id: string, recipeId: string, quantity: number | null, unit: string | null) => ({
    recipeId,
    canonicalIngredientId: id,
    quantity,
    quantityMax: null,
    unit,
    lineBuyAs: null,
  });
  const cook = (createdAt: string, recipeId: string, batch = 1) => ({
    createdAt,
    recipeId,
    batch,
  });
  const catalog = { c: cumin, s: salt };

  it.each([
    ['no cooks', [], {}, []],
    ['one cook after the answer', [cook('2026-11-26T18:00:00Z', 'r1')], {}, [1]],
    ['a cook before the answer is not counted', [cook('2026-11-24T18:00:00Z', 'r1')], {}, []],
    ['a recipe without the item is not counted', [cook('2026-11-26T18:00:00Z', 'r9')], {}, []],
    ['a batch of two counts twice', [cook('2026-11-26T18:00:00Z', 'r1', 2)], {}, [2]],
    [
      'three cooks',
      [
        cook('2026-11-26T18:00:00Z', 'r1'),
        cook('2026-11-27T18:00:00Z', 'r1'),
        cook('2026-11-28T18:00:00Z', 'r1'),
      ],
      {},
      [1, 1, 1],
    ],
  ])('%s', (_n, cooks, _x, expected) => {
    const out = usesSince(checks, cooks, [line('c', 'r1', null, null)], catalog);
    expect(out.c).toEqual(expected);
  });

  it('counts a recipe with two lines once, at the larger', () => {
    const out = usesSince(
      checks,
      [cook('2026-11-26T18:00:00Z', 'r1')],
      [line('c', 'r1', 1, 'tsp'), line('c', 'r1', 3, 'tbsp')],
      catalog,
    );
    expect(out.c).toEqual([2]);
  });

  it('is a plain object that crosses to the client (#437)', () => {
    const out = usesSince(
      checks,
      [cook('2026-11-26T18:00:00Z', 'r1')],
      [line('c', 'r1', null, null)],
      catalog,
    );
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
    expect(JSON.parse(JSON.stringify(out))).toEqual(out);
  });

  it('never counts salt', () => {
    const out = usesSince(
      checks,
      [cook('2026-11-26T18:00:00Z', 'r1')],
      [line('s', 'r1', 1, 'tsp')],
      catalog,
    );
    expect(out.s).toEqual([]);
  });
});

describe('stockNote', () => {
  const inputs = (level: 'some' | 'out', usesList: number[]): StockInputs => ({
    mode: 'smart',
    intervalDays: 7,
    timeZone: null,
    checks: { c: { level, checkedAt: '2026-11-26T09:00:00Z' } },
    lasts: {},
    uses: { c: usesList },
  });
  const now = new Date('2026-11-29T12:00:00Z');
  const g = { name: 'cumin', buyAs: 'pantry' as const };

  it.each([
    ['a kept Some', 'some', [], 'Some, checked 3 days ago.'],
    ['a kept Out', 'out', [], 'Out, checked 3 days ago.'],
    ['three cooks since Some', 'some', [1, 1, 1], 'Probably running low.'],
    ['six cooks since Some', 'some', [1, 1, 1, 1, 1, 1], 'Probably out.'],
  ] as const)('%s', (_n, level, usesList, expected) => {
    const view = stockView(g, 'c', inputs(level, [...usesList]), now);
    expect(stockNote(view, checkedAgo)).toBe(expected);
  });

  it('says nothing when the page asks', () => {
    const view = stockView(g, 'c', { ...inputs('some', []), checks: {} }, now);
    expect(stockNote(view, checkedAgo)).toBeNull();
  });
});

describe('stockLevelFor', () => {
  const now = new Date('2026-11-29T12:00:00Z');
  const base = {
    mode: 'smart' as const,
    intervalDays: 7,
    timeZone: null,
    checks: { c: { level: 'some' as const, checkedAt: '2026-11-28T09:00:00Z' } },
    lasts: {},
    uses: { c: [1, 1, 1] },
    catalog: {
      c: { name: 'cumin', buyAs: 'pantry' as const, lasts: 'normal' as const },
      m: { name: 'milk', buyAs: 'whole' as const, lasts: 'normal' as const },
      s: { name: 'salt', buyAs: 'pantry' as const, lasts: 'normal' as const },
    },
  };

  it.each([
    ['a pantry item with cooks since', 'c', null, base, { name: 'cumin', level: 'low' }],
    [
      'a pantry item never answered',
      'c',
      null,
      { ...base, checks: {} },
      { name: 'cumin', level: null },
    ],
    ['not a pantry item', 'm', null, base, null],
    ['a line set to pantry', 'm', 'pantry', base, { name: 'milk', level: null }],
    ['salt', 's', null, base, null],
    ['never ask', 'c', null, { ...base, mode: 'never' as const }, null],
    ['unknown ingredient', 'z', null, base, null],
  ] as const)('%s', (_n, id, lineKind, stock, expected) => {
    expect(stockLevelFor(id, lineKind, stock, now)).toEqual(expected);
  });
});
