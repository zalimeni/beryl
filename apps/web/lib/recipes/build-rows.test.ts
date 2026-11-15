import { describe, expect, it } from 'vitest';
import { buildIndex, buildIngredientRows, countFlagged } from './build-rows';

const onion = '20000000-0000-4000-8000-000000000001';
const butter = '20000000-0000-4000-8000-000000000002';

const index = buildIndex([
  { id: onion, name: 'onion', aliases: ['yellow onion'] },
  { id: butter, name: 'butter', aliases: [] },
]);

describe('buildIngredientRows', () => {
  it('returns no rows for blank text', () => {
    expect(buildIngredientRows('', index)).toEqual([]);
    expect(buildIngredientRows('\n  \n', index)).toEqual([]);
  });

  it('builds a matched row with parsed fields', () => {
    expect(buildIngredientRows('2 tbsp butter, softened', index)).toEqual([
      {
        position: 0,
        section: null,
        original_text: '2 tbsp butter, softened',
        quantity: 2,
        quantity_max: null,
        unit: 'tbsp',
        canonical_ingredient_id: butter,
        note: 'softened',
        needs_review: false,
      },
    ]);
  });

  it('matches through an alias', () => {
    const [row] = buildIngredientRows('1 yellow onion', index);
    expect(row?.canonical_ingredient_id).toBe(onion);
    expect(row?.needs_review).toBe(false);
  });

  it('flags an unmatched item but still builds the row', () => {
    const [row] = buildIngredientRows('1 cup mystery flour', index);
    expect(row).toMatchObject({
      original_text: '1 cup mystery flour',
      canonical_ingredient_id: null,
      needs_review: true,
    });
  });

  it('flags a line the parser is unsure about', () => {
    const [row] = buildIngredientRows('2 tbsp honey or maple syrup', index);
    expect(row?.needs_review).toBe(true);
  });

  it('numbers lines and sets sections, skipping header lines', () => {
    const rows = buildIngredientRows('1 onion\nFor the sauce:\n2 tbsp butter\n\n1 onion', index);
    expect(rows.map((row) => [row.position, row.section, row.original_text])).toEqual([
      [0, null, '1 onion'],
      [1, 'sauce', '2 tbsp butter'],
      [2, 'sauce', '1 onion'],
    ]);
  });

  it('never throws on odd input and keeps every line', () => {
    const text = ['???', '1/0 cup flour', '0 eggs', '3-2 cups milk', '1 onion'].join('\n');
    const rows = buildIngredientRows(text, index);
    expect(rows).toHaveLength(5);
    expect(rows.map((row) => row.original_text)).toEqual(text.split('\n'));
    expect(rows.every((row) => row.quantity === null || row.quantity > 0)).toBe(true);
  });
});

describe('countFlagged', () => {
  it('counts rows that need review', () => {
    const rows = buildIngredientRows('1 onion\n1 cup mystery\n2 tbsp honey or maple syrup', index);
    expect(countFlagged(rows)).toBe(2);
    expect(countFlagged([])).toBe(0);
  });
});
