import { describe, expect, it } from 'vitest';
import {
  BERYL_MARKER,
  buildGroceryDraft,
  formatLineNotes,
  formatLineTitle,
  friendlyNumber,
  groupTitle,
  heldLines,
  type GroceryBuyAs,
  type OpenLineInput,
  type RecipeLineInput,
} from './combine';

let pos = 0;
function line(o: Partial<RecipeLineInput> = {}): RecipeLineInput {
  return {
    recipeId: 'r1',
    recipeTitle: 'Chilli',
    position: pos++,
    canonicalIngredientId: 'ing-onion',
    ingredientName: 'onion',
    item: 'onion',
    originalText: 'x',
    quantity: 1,
    quantityMax: null,
    unit: null,
    buyAs: 'measured',
    lineBuyAs: null,
    reviewReason: null,
    ...o,
  };
}
const open = (o: Partial<OpenLineInput> = {}): OpenLineInput => ({
  id: 'o1',
  status: 'pending',
  canonicalIngredientId: 'ing-onion',
  itemNorm: 'onion',
  buyAs: 'measured',
  amounts: [],
  ...o,
});
const text = (lines: RecipeLineInput[]) => buildGroceryDraft(lines, [])[0]?.amountText;

describe('amounts', () => {
  it.each([
    ['same bare count adds', [line({ quantity: 1 }), line({ quantity: 2, recipeId: 'r2' })], '3'],
    [
      'same unit adds',
      [line({ quantity: 100, unit: 'g' }), line({ quantity: 50, unit: 'g' })],
      '150 g',
    ],
    ['range uses upper end', [line({ quantity: 2, quantityMax: 3 })], '3'],
    [
      'g + kg converts to kg',
      [line({ quantity: 500, unit: 'g' }), line({ quantity: 1, unit: 'kg' })],
      '1 1/2 kg',
    ],
    [
      'g + kg stays g when small',
      [line({ quantity: 200, unit: 'g' }), line({ quantity: 0.1, unit: 'kg' })],
      '300 g',
    ],
    [
      'ml + l converts',
      [line({ quantity: 250, unit: 'ml' }), line({ quantity: 1, unit: 'l' })],
      '1 1/4 l',
    ],
    [
      'oz + lb converts',
      [line({ quantity: 8, unit: 'oz' }), line({ quantity: 1, unit: 'lb' })],
      '1 1/2 lb',
    ],
    ['lone kg is not rewritten', [line({ quantity: 1500, unit: 'g' })], '1500 g'],
    [
      'g + tbsp lists both',
      [line({ quantity: 200, unit: 'g' }), line({ quantity: 2, unit: 'tbsp' })],
      '200 g + 2 tbsp',
    ],
    [
      'tbsp + tsp never convert',
      [line({ quantity: 2, unit: 'tbsp' }), line({ quantity: 1, unit: 'tsp' })],
      '2 tbsp + 1 tsp',
    ],
    [
      'cups + ml never convert',
      [line({ quantity: 1, unit: 'cup' }), line({ quantity: 100, unit: 'ml' })],
      '1 cup + 100 ml',
    ],
    [
      'cloves + head never convert',
      [line({ quantity: 2, unit: 'clove' }), line({ quantity: 1, unit: 'head' })],
      '2 cloves + 1 head',
    ],
    [
      'tins + g stay apart',
      [line({ quantity: 2, unit: 'tin' }), line({ quantity: 400, unit: 'g' })],
      '2 tins + 400 g',
    ],
    ['no quantity gives no amount', [line({ quantity: null })], undefined],
    [
      'unit alias is normalised',
      [line({ quantity: 1, unit: 'tablespoon' }), line({ quantity: 1, unit: 'tbsp' })],
      '2 tbsp',
    ],
  ])('%s', (_n, lines, expected) => {
    expect(text(lines) ?? undefined).toBe(expected);
  });

  it.each([
    [3, '3'],
    [0.5, '1/2'],
    [1.5, '1 1/2'],
    [1 / 3, '1/3'],
    [2.25, '2 1/4'],
    [0.75, '3/4'],
    [0.125, '0.13'],
    [1.666666, '1 2/3'],
  ])('friendlyNumber(%s)', (n, expected) => {
    expect(friendlyNumber(n)).toBe(expected);
  });
});

describe('skipping and grouping', () => {
  it.each([
    [
      'review reason equipment',
      line({ reviewReason: 'equipment', canonicalIngredientId: null, item: 'bowl' }),
    ],
    ['equipment item', line({ canonicalIngredientId: null, item: 'baking tray' })],
    ['no item and no catalog id', line({ canonicalIngredientId: null, item: null })],
  ])('skips %s', (_n, l) => {
    expect(buildGroceryDraft([l], [])).toEqual([]);
  });

  it('groups unmatched items by singular text and keeps them not sure', () => {
    const noCat = { canonicalIngredientId: null, ingredientName: null, buyAs: null };
    const g = buildGroceryDraft(
      [
        line({ ...noCat, item: 'Shallots', recipeId: 'r1', recipeTitle: 'A' }),
        line({ ...noCat, item: 'shallot', recipeId: 'r2', recipeTitle: 'B' }),
      ],
      [],
    );
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({
      key: 't:shallot',
      name: 'Shallots',
      buyAs: null,
      notSure: true,
      amountText: '2',
      recipeTitles: ['A', 'B'],
    });
  });

  it('uses the catalog name with a capital letter and keeps recipes in first-seen order', () => {
    const g = buildGroceryDraft(
      [
        line({ recipeId: 'r1', recipeTitle: 'Chilli', position: 3 }),
        line({ recipeId: 'r2', recipeTitle: 'Dal', position: 1 }),
        line({ recipeId: 'r1', recipeTitle: 'Chilli', position: 5 }),
      ],
      [],
    );
    expect(g[0]).toMatchObject({
      name: 'Onion',
      recipeIds: ['r1', 'r2'],
      recipeTitles: ['Chilli', 'Dal'],
      sources: [
        { recipeId: 'r1', position: 3 },
        { recipeId: 'r2', position: 1 },
        { recipeId: 'r1', position: 5 },
      ],
    });
  });

  it('puts not-sure groups first, then first appearance', () => {
    const g = buildGroceryDraft(
      [
        line({ canonicalIngredientId: 'a', ingredientName: 'apple' }),
        line({ canonicalIngredientId: 'b', ingredientName: 'bean', buyAs: null }),
        line({ canonicalIngredientId: 'c', ingredientName: 'cumin' }),
        line({ canonicalIngredientId: null, ingredientName: null, item: 'zest', buyAs: null }),
      ],
      [],
    );
    expect(g.map((x) => x.name)).toEqual(['Bean', 'zest', 'Apple', 'Cumin']);
  });
});

const KINDS: (GroceryBuyAs | null)[] = ['pantry', 'whole', 'measured', null];

describe('kinds', () => {
  it.each(KINDS)('same kind %s combines into one line', (k) => {
    const g = buildGroceryDraft(
      [
        line({ buyAs: k, recipeId: 'r1', recipeTitle: 'A' }),
        line({ buyAs: k, recipeId: 'r2', recipeTitle: 'B' }),
      ],
      [],
    );
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ buyAs: k, conflict: false, recipeTitles: ['A', 'B'] });
  });

  it.each([
    ['pantry', 'whole'],
    ['pantry', 'measured'],
    ['whole', 'measured'],
    ['pantry', null],
    ['whole', null],
    ['measured', null],
  ] as const)('override %s against catalog %s splits with conflict', (a, b) => {
    // Recipe A overrides to `a`; recipe B uses the catalog kind `b`.
    const g = buildGroceryDraft(
      [
        line({ buyAs: b, lineBuyAs: a, recipeId: 'r1', recipeTitle: 'A', quantity: 2 }),
        line({ buyAs: b, lineBuyAs: null, recipeId: 'r2', recipeTitle: 'B', quantity: 1 }),
      ],
      [],
    );
    expect(g).toHaveLength(2);
    expect(g.every((x) => x.conflict)).toBe(true);
    const byKind = Object.fromEntries(g.map((x) => [String(x.buyAs), x]));
    expect(byKind[a]).toMatchObject({ recipeTitles: ['A'], amountText: '2' });
    expect(byKind[String(b)]).toMatchObject({ recipeTitles: ['B'], amountText: '1' });
  });

  it('an override equal to the catalog kind is not a conflict', () => {
    const g = buildGroceryDraft([line({ lineBuyAs: 'measured' }), line({})], []);
    expect(g).toHaveLength(1);
    expect(g[0]?.conflict).toBe(false);
  });

  it('an override beats the catalog kind', () => {
    const g = buildGroceryDraft([line({ buyAs: 'measured', lineBuyAs: 'whole' })], []);
    expect(g[0]).toMatchObject({ buyAs: 'whole', conflict: false });
  });

  it('an absent lineBuyAs field uses the catalog kind', () => {
    const l = line();
    delete l.lineBuyAs;
    expect(buildGroceryDraft([l], [])[0]?.buyAs).toBe('measured');
  });

  it('ticks by kind', () => {
    const t = (k: GroceryBuyAs | null) => buildGroceryDraft([line({ buyAs: k })], [])[0]?.ticked;
    expect([t('pantry'), t('whole'), t('measured'), t(null)]).toEqual([false, true, true, true]);
  });
});

describe('open lines', () => {
  it.each([
    ['whole', 'pending', 'already-on-list'],
    ['whole', 'claimed', 'already-on-list'],
    ['whole', 'on_list', 'already-on-list'],
    ['pantry', 'pending', 'already-on-list'],
    ['pantry', 'on_list', 'already-on-list'],
    ['measured', 'pending', 'merge'],
    ['measured', 'claimed', 'new'],
    ['measured', 'on_list', 'new'],
  ] as const)('%s with a %s line is %s', (kind, status, action) => {
    const g = buildGroceryDraft([line({ buyAs: kind })], [open({ buyAs: kind, status })]);
    expect(g[0]?.existing).toEqual({ lineId: 'o1', action });
    expect(g[0]?.ticked).toBe(kind === 'measured');
  });

  it('has no existing line when none matches', () => {
    const g = buildGroceryDraft([line()], [open({ canonicalIngredientId: 'other' })]);
    expect(g[0]?.existing).toBeNull();
  });

  it('matches unmatched items by normalised text', () => {
    const g = buildGroceryDraft(
      [line({ canonicalIngredientId: null, item: 'Shallots', buyAs: 'whole' })],
      [open({ canonicalIngredientId: null, itemNorm: 'shallot', buyAs: 'whole' })],
    );
    expect(g[0]?.existing?.action).toBe('already-on-list');
  });
});

describe('titles and notes', () => {
  it('a pantry group keeps its amount and sends none unless includeAmount', () => {
    const [g] = buildGroceryDraft([line({ buyAs: 'pantry', quantity: 1, unit: 'tsp' })], []);
    expect(g).toMatchObject({ amountText: '1 tsp', includeAmount: false });
    expect(groupTitle(g!)).toBe('Onion');
    expect(groupTitle({ ...g!, includeAmount: true })).toBe('Onion · 1 tsp');
  });

  it.each([
    ['whole', true, 'Onion'],
    ['measured', false, 'Onion · 3'],
    [null, false, 'Onion · 3'],
  ] as const)('title for %s', (kind, includeAmount, expected) => {
    const [g] = buildGroceryDraft([line({ buyAs: kind, quantity: 3 })], []);
    expect(groupTitle({ ...g!, includeAmount })).toBe(expected);
  });

  it.each([
    ['Onions', '3', 'Onions · 3'],
    ['Milk', null, 'Milk'],
    ['Butter', '200 g + 2 tbsp', 'Butter · 200 g + 2 tbsp'],
  ])('formatLineTitle(%s, %s)', (n, a, expected) => {
    expect(formatLineTitle(n, a)).toBe(expected);
  });

  it('formats notes', () => {
    expect(BERYL_MARKER).toBe('via Beryl');
    expect(formatLineNotes(['Chilli', 'Dal'])).toBe('via Beryl · Chilli, Dal');
    expect(formatLineNotes([])).toBe('via Beryl');
  });

  it('cuts notes to 500 on a whole name with an ellipsis', () => {
    const names = Array.from({ length: 100 }, (_, i) => `Recipe number ${i}`);
    const out = formatLineNotes(names);
    expect(out.length).toBeLessThanOrEqual(500);
    expect(out.startsWith('via Beryl · Recipe number 0, Recipe number 1')).toBe(true);
    expect(out.endsWith('…')).toBe(true);
    expect(names.some((n) => out.endsWith(`${n}…`))).toBe(true);
  });

  it('keeps just the marker and an ellipsis when the first name is too long', () => {
    expect(formatLineNotes(['x'.repeat(600)])).toBe('via Beryl · …');
  });
});

describe('batch (#381)', () => {
  const pasta = (o: Partial<RecipeLineInput> = {}) =>
    line({
      canonicalIngredientId: 'ing-pasta',
      ingredientName: 'pasta',
      item: 'pasta',
      quantity: 200,
      unit: 'g',
      ...o,
    });

  it.each([
    [0.5, '100 g'],
    [1, '200 g'],
    [2, '400 g'],
    [3, '600 g'],
    [4, '800 g'],
  ])('batch %s makes the amount %s', (batch, text) => {
    expect(buildGroceryDraft([pasta({ batch })])[0]?.amountText).toBe(text);
  });

  it('treats an absent batch as 1', () => {
    expect(buildGroceryDraft([pasta()])[0]?.amountText).toBe('200 g');
  });

  it('scales each line before lines combine across recipes', () => {
    const draft = buildGroceryDraft([
      pasta({ recipeId: 'r1', batch: 0.5 }),
      pasta({ recipeId: 'r2', recipeTitle: 'Bake', quantity: 300, batch: 2 }),
    ]);
    expect(draft).toHaveLength(1);
    expect(draft[0]?.amountText).toBe('700 g');
    expect(draft[0]?.recipeIds).toEqual(['r1', 'r2']);
  });

  it('converts after scaling', () => {
    const draft = buildGroceryDraft([
      pasta({ quantity: 500, batch: 2 }),
      pasta({ recipeId: 'r2', quantity: 1, unit: 'kg', batch: 1 }),
    ]);
    expect(draft[0]?.amounts).toEqual([{ unit: 'kg', quantity: 2 }]);
  });

  it('scales a range at its top, and counts', () => {
    const eggs = line({ quantity: 2, quantityMax: 3, unit: null, batch: 2 });
    expect(buildGroceryDraft([eggs])[0]?.amounts).toEqual([{ unit: null, quantity: 6 }]);
  });

  it('keeps a half readable', () => {
    expect(buildGroceryDraft([line({ quantity: 3, batch: 0.5 })])[0]?.amountText).toBe('1 1/2');
  });

  it('scales a pantry amount, which is sent only when asked', () => {
    const draft = buildGroceryDraft([
      pasta({ buyAs: 'pantry', quantity: 1, unit: 'tsp', batch: 2 }),
    ]);
    expect(draft[0]?.amountText).toBe('2 tsp');
  });

  it('leaves a line with no amount alone', () => {
    const draft = buildGroceryDraft([line({ quantity: null, batch: 3 })]);
    expect(draft[0]?.amounts).toEqual([]);
  });
});

describe('flagged lines in a batch (#381)', () => {
  const flagged = (o: Partial<RecipeLineInput> = {}) =>
    line({ flagged: true, originalText: '1 bunch of asparagus', quantity: 1, ...o });

  it.each([
    ['batch 2', 2, true],
    ['batch 0.5', 0.5, true],
    ['batch 1', 1, false],
    ['no batch', undefined, false],
  ])('%s holds a flagged line: %s', (_name, batch, held) => {
    const l = flagged({ batch });
    expect(heldLines([l])).toEqual(held ? [l] : []);
    expect(buildGroceryDraft([l])).toHaveLength(held ? 0 : 1);
  });

  it('does not hold a flagged line with no amount, and sends it as before', () => {
    const l = flagged({ originalText: 'salt to taste', quantity: null, batch: 2 });
    expect(heldLines([l])).toEqual([]);
    expect(buildGroceryDraft([l])).toHaveLength(1);
  });

  it('does not hold a line that is not flagged', () => {
    expect(heldLines([line({ batch: 2 })])).toEqual([]);
  });

  it.each([
    ['equipment', { reviewReason: 'equipment' }],
    ['made in the recipe', { madeInRecipe: 'sauce' }],
  ])('does not hold a %s line', (_name, o) => {
    expect(heldLines([flagged({ batch: 2, ...o })])).toEqual([]);
  });
});
