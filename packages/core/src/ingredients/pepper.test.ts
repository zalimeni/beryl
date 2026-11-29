import { describe, expect, it } from 'vitest';
import { buildCatalogIndex, matchLineItem, type CatalogEntry } from './match';
import { parseIngredientLine } from './parse';

const catalog: CatalogEntry[] = [
  {
    id: 'black',
    name: 'black pepper',
    aliases: ['pepper', 'ground pepper', 'ground black pepper', 'cracked pepper'],
  },
  { id: 'bell', name: 'bell pepper', aliases: ['sweet pepper', 'orange pepper'] },
  { id: 'red', name: 'red bell pepper', aliases: ['red pepper'] },
  { id: 'green', name: 'green bell pepper', aliases: ['green pepper'] },
  { id: 'yellow', name: 'yellow bell pepper', aliases: ['yellow pepper'] },
  { id: 'salt-pepper', name: 'salt and pepper', aliases: [] },
];
const index = buildCatalogIndex(catalog);

/** The line is read, then its item is matched, the way recipe import does it. */
function read(line: string): { ingredient: string | null; flagged: boolean } {
  const parsed = parseIngredientLine(line);
  const match = parsed.item === null ? null : matchLineItem(parsed.item, index);
  const reasons = [...parsed.reviewReasons, ...(match?.id ? [] : ['unmatched-item'])];
  return { ingredient: match?.id ?? null, flagged: reasons.length > 0 };
}

describe('pepper: spice or vegetable', () => {
  it.each([
    ['3 peppers, sliced', 'bell', false],
    ['2 red peppers', 'red', false],
    ['1 green pepper, diced', 'green', false],
    ['1 yellow bell pepper', 'yellow', false],
    ['2 orange peppers', 'bell', false],
    ['1 large pepper', 'bell', false],
    ['1 lb peppers, seeded', 'bell', false],
    ['1 tsp pepper', 'black', false],
    ['a pinch of pepper', 'black', false],
    ['pepper, to taste', 'black', false],
    ['1/2 tsp ground black pepper', 'black', false],
    ['1 tsp cracked pepper', 'black', false],
    ['salt and pepper to taste', 'salt-pepper', true],
    ['1 pepper', 'black', true],
  ])('%s', (line, ingredient, flagged) => {
    expect(read(line)).toEqual({ ingredient, flagged });
  });

  it('flags a bare counted pepper so a person picks', () => {
    expect(parseIngredientLine('1 pepper').reviewReasons).toEqual(['alternative']);
  });

  it.each([
    ['3 peppers, sliced', 'bell pepper'],
    ['1 pepper, diced', 'bell pepper'],
    ['1 tsp pepper', 'pepper'],
    ['1/4 tsp pepper, divided', 'pepper'],
    ['pepper', 'pepper'],
    ['1 pepper', 'pepper'],
    ['1 pepper, ground', 'pepper'],
  ])('reads %s as the item %s', (line, item) => {
    expect(parseIngredientLine(line).item).toBe(item);
  });
});
