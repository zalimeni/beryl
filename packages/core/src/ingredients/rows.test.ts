import { describe, expect, it } from 'vitest';
import { buildCatalogIndex, matchWithIndex, type CanonicalMatch } from './match';
import { parseIngredientBlock, parseIngredientLine } from './parse';
import { reviewReasonsWithMatch, toRecipeIngredientRows } from './rows';

const matched: CanonicalMatch = { id: 'some-id', method: 'name' };
const unmatched: CanonicalMatch = { id: null, method: 'none' };

describe('toRecipeIngredientRows', () => {
  it('maps a block to rows shaped like recipe_ingredients', () => {
    const lines = parseIngredientBlock('For the sauce:\n2-3 tbsp butter, melted\n1 cup milk');
    const index = buildCatalogIndex([{ id: 'butter-id', name: 'butter', aliases: [] }]);
    const rows = toRecipeIngredientRows(
      lines,
      lines.map((line) => matchWithIndex(line.item ?? '', index)),
    );
    expect(rows).toEqual([
      {
        position: 0,
        section: 'sauce',
        original_text: '2-3 tbsp butter, melted',
        quantity: 2,
        quantity_max: 3,
        unit: 'tbsp',
        canonical_ingredient_id: 'butter-id',
        note: 'melted',
        needs_review: false,
        item: 'butter',
        flag_only_unmatched: false,
      },
      {
        position: 1,
        section: 'sauce',
        original_text: '1 cup milk',
        quantity: 1,
        quantity_max: null,
        unit: 'cup',
        canonical_ingredient_id: null,
        note: null,
        needs_review: true,
        item: 'milk',
        flag_only_unmatched: true,
      },
    ]);
  });

  it('uses only column names from the table, with no id or timestamps', () => {
    const [row] = toRecipeIngredientRows([parseIngredientLine('1 egg')], [matched]);
    expect(Object.keys(row ?? {}).sort()).toEqual(
      [
        'canonical_ingredient_id',
        'flag_only_unmatched',
        'item',
        'needs_review',
        'note',
        'original_text',
        'position',
        'quantity',
        'quantity_max',
        'section',
        'unit',
      ].sort(),
    );
  });

  it('uses the array index when a line has no position', () => {
    const lines = [parseIngredientLine('1 egg'), parseIngredientLine('2 cups rice')];
    const rows = toRecipeIngredientRows(lines, [matched, matched]);
    expect(rows.map((row) => row.position)).toEqual([0, 1]);
  });

  it('keeps flagged lines flagged even when the item matched', () => {
    const [row] = toRecipeIngredientRows([parseIngredientLine('honey or maple syrup')], [matched]);
    expect(row?.needs_review).toBe(true);
  });

  it('does not store an amount the database would reject', () => {
    const [row] = toRecipeIngredientRows([parseIngredientLine('0 cups flour')], [matched]);
    expect(row).toMatchObject({ quantity: null, quantity_max: null, needs_review: true });
    const backwards = { ...parseIngredientLine('2 cups flour'), quantity: 3, quantityMax: 2 };
    expect(toRecipeIngredientRows([backwards], [matched])[0]).toMatchObject({
      quantity: null,
      quantity_max: null,
      needs_review: true,
    });
  });

  it('keeps a line with no amount', () => {
    const [row] = toRecipeIngredientRows([parseIngredientLine('salt, to taste')], [matched]);
    expect(row).toMatchObject({
      quantity: null,
      quantity_max: null,
      unit: null,
      needs_review: false,
    });
  });

  it.each<[string, string, CanonicalMatch, string | null, boolean]>([
    ['an unmatched item', '1 cup flour', unmatched, 'flour', true],
    ['a matched item', '1 cup flour', matched, 'flour', false],
    ['a second flag reason', 'honey or maple syrup', unmatched, 'honey', false],
    ['a flag reason but a match', 'honey or maple syrup', matched, 'honey', false],
    ['no item', '2 cups', unmatched, null, false],
    ['an amount the database rejects', '0 cups flour', unmatched, 'flour', false],
  ])('stores item and flag_only_unmatched for %s', (_label, text, match, item, only) => {
    const [row] = toRecipeIngredientRows([parseIngredientLine(text)], [match]);
    expect(row).toMatchObject({ item, flag_only_unmatched: only });
  });

  it.each([
    ['Kosher   Salt', 'kosher salt'],
    ['  Salt ', 'salt'],
    ['   ', null],
  ])('stores the item %j as %j', (item, expected) => {
    const line = { ...parseIngredientLine('1 tsp salt'), item };
    expect(toRecipeIngredientRows([line], [matched])[0]?.item).toBe(expected);
  });

  it('throws when the arrays differ in length', () => {
    expect(() => toRecipeIngredientRows([parseIngredientLine('1 egg')], [])).toThrow(RangeError);
  });

  it('throws on a header line', () => {
    expect(() =>
      toRecipeIngredientRows([parseIngredientLine('For the sauce:')], [matched]),
    ).toThrow(RangeError);
  });
});

describe('reviewReasonsWithMatch', () => {
  it('adds unmatched-item when an item found no canonical ingredient', () => {
    const parsed = parseIngredientLine('1 cup flour');
    expect(reviewReasonsWithMatch(parsed, unmatched)).toEqual(['unmatched-item']);
    expect(reviewReasonsWithMatch(parsed, matched)).toEqual([]);
  });

  it('adds nothing when there is no item to match', () => {
    const parsed = parseIngredientLine('2 cups');
    expect(reviewReasonsWithMatch(parsed, unmatched)).toEqual(['no-item']);
  });

  it('keeps the parser reasons first', () => {
    const parsed = parseIngredientLine('honey or maple syrup');
    expect(reviewReasonsWithMatch(parsed, unmatched)).toEqual(['alternative', 'unmatched-item']);
  });
});
