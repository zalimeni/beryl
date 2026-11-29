import { describe, expect, it } from 'vitest';
import {
  addedText,
  BASKET_LIMIT,
  basketRecipes,
  defaultLineCount,
  sendNowDefaults,
  stockTicks,
} from './basket';
import { buildGroceryDraft, type RecipeLineInput } from './combine';
import { groupId } from './merge-send';

const line = (over: Partial<RecipeLineInput>): RecipeLineInput => ({
  recipeId: 'r1',
  recipeTitle: 'Chilli',
  position: 0,
  canonicalIngredientId: null,
  ingredientName: null,
  item: 'onion',
  originalText: '1 onion',
  quantity: 1,
  quantityMax: null,
  unit: null,
  buyAs: 'measured',
  lineBuyAs: null,
  reviewReason: null,
  flagged: false,
  ...over,
});

const draftOf = (...lines: RecipeLineInput[]) => buildGroceryDraft(lines);

describe('basketRecipes', () => {
  it.each([
    ['empty', [], [], {}],
    [
      'keeps the order and leaves batch 1 out',
      [
        { recipeId: 'a', batch: 1 },
        { recipeId: 'b', batch: 2 },
      ],
      ['a', 'b'],
      { b: 2 },
    ],
    [
      'a repeated recipe counts once, at its last batch',
      [
        { recipeId: 'a', batch: 2 },
        { recipeId: 'b', batch: 0.5 },
        { recipeId: 'a', batch: 3 },
      ],
      ['a', 'b'],
      { a: 3, b: 0.5 },
    ],
    ['an odd batch counts as 1', [{ recipeId: 'a', batch: 7 }], ['a'], {}],
  ])('%s', (_name, entries, ids, batches) => {
    const out = basketRecipes(entries);
    expect(out.recipeIds).toEqual(ids);
    expect({ ...out.batches }).toEqual(batches);
  });

  it('holds at most the review limit', () => {
    const entries = Array.from({ length: BASKET_LIMIT + 5 }, (_, i) => ({
      recipeId: `r${i}`,
      batch: 1,
    }));
    expect(basketRecipes(entries).recipeIds).toHaveLength(BASKET_LIMIT);
  });
});

describe('sendNowDefaults', () => {
  const milk = line({
    position: 0,
    item: 'milk',
    ingredientName: 'milk',
    canonicalIngredientId: 'm',
    buyAs: 'whole',
  });
  const cumin = line({
    position: 1,
    item: 'cumin',
    ingredientName: 'cumin',
    canonicalIngredientId: 'c',
    buyAs: 'pantry',
  });
  const mystery = line({ position: 2, item: 'sumac', buyAs: null });

  it('ticks as the review does: pantry unticked, the rest ticked', () => {
    const draft = draftOf(milk, cumin, mystery);
    const { choices, noKind } = sendNowDefaults(draft);
    const ticked = Object.entries(choices)
      .filter(([, c]) => c.ticked)
      .map(([id]) => id);
    expect(ticked.sort()).toEqual(['c:m|whole', 't:sumac|none']);
    expect(noKind.map((g) => g.name)).toEqual(['sumac']);
    expect(Object.values(choices).every((c) => !c.includeAmount && c.amountText === null)).toBe(
      true,
    );
  });

  it.each([
    ['Need it ticks a pantry group', 'c:c|pantry', true, 2],
    ['Have it unticks a whole group', 'c:m|whole', false, 0],
  ])('%s', (_name, id, tick, expected) => {
    const draft = draftOf(milk, cumin);
    expect(defaultLineCount(draft)).toBe(1);
    expect(defaultLineCount(draft, { [id]: tick })).toBe(expected);
    expect(sendNowDefaults(draft, { [id]: tick }).choices[id]?.ticked).toBe(tick);
  });

  it('counts the lines it would send', () => {
    expect(defaultLineCount(draftOf(milk, cumin, mystery))).toBe(2);
    expect(defaultLineCount([])).toBe(0);
  });
});

describe('stockTicks', () => {
  const cumin = line({
    item: 'cumin',
    ingredientName: 'cumin',
    canonicalIngredientId: 'c',
    buyAs: 'pantry',
  });
  const milk = line({
    position: 1,
    item: 'milk',
    ingredientName: 'milk',
    canonicalIngredientId: 'm',
    buyAs: 'whole',
  });
  const now = new Date('2026-11-28T12:00:00Z');
  const draft = draftOf(cumin, milk);

  it.each([
    [
      'a kept "Have it" unticks',
      { c: { have: true, checkedAt: '2026-11-27T09:00:00Z' } },
      { 'c:c|pantry': false },
    ],
    [
      'a kept "Need it" ticks',
      { c: { have: false, checkedAt: '2026-11-27T09:00:00Z' } },
      { 'c:c|pantry': true },
    ],
    ['an old answer asks again', { c: { have: true, checkedAt: '2026-11-01T09:00:00Z' } }, {}],
    ['no answer', {}, {}],
    [
      'a whole item asks only after "Have it"',
      { m: { have: false, checkedAt: '2026-11-27T09:00:00Z' } },
      {},
    ],
    [
      'a whole item with "Have it" unticks',
      { m: { have: true, checkedAt: '2026-11-27T09:00:00Z' } },
      { 'c:m|whole': false },
    ],
  ])('%s', (_name, checks, expected) => {
    expect(stockTicks(draft, checks, now, 7, null)).toEqual(expected);
  });

  it('ignores a group with no catalog ingredient', () => {
    const d = draftOf(line({ buyAs: 'pantry' }));
    expect(
      stockTicks(d, { x: { have: true, checkedAt: '2026-11-27T09:00:00Z' } }, now, 7, null),
    ).toEqual({});
    expect(groupId(d[0]!)).toBe('t:onion|pantry');
  });
});

describe('addedText', () => {
  it.each([
    [8, ['Chilli'], 'Added 8 items from Chilli'],
    [1, ['Dal'], 'Added 1 item from Dal'],
    [12, ['A', 'B', 'C', 'D', 'E'], 'Added 12 items from 5 recipes'],
    [3, ['A', 'B'], 'Added 3 items from 2 recipes'],
    [0, ['Chilli'], 'Added Chilli. Nothing to buy for it by default.'],
    [0, ['A', 'B'], 'Added 2 recipes. Nothing to buy for it by default.'],
  ])('%s items, %j', (items, titles, text) => {
    expect(addedText(items, titles)).toBe(text);
  });
});
