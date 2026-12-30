import { describe, expect, it } from 'vitest';
import { cleanLine, dropParentheses } from './normalize';

describe('cleanLine', () => {
  it.each([
    ['  2 cups   sugar  ', '2 cups sugar'],
    ['• 2 tbsp oil', '2 tbsp oil'],
    ['- 1 cup flour.', '1 cup flour'],
    ['1½ cups flour', '1 1/2 cups flour'],
    ['1 ½ tsp salt', '1 1/2 tsp salt'],
    ['¾ cup sugar', '3/4 cup sugar'],
    ['1⁄2 cup oats', '1/2 cup oats'],
    ['1 1⁄2 cups oats', '1 1/2 cups oats'],
    ['1-1/2 cups milk', '1 1/2 cups milk'],
    ['1 and 1/2 cups rice', '1 1/2 cups rice'],
    ['1,000 g flour', '1000 g flour'],
    ['25 g/1 oz butter', '25 g butter'],
    ['250g flour', '250 g flour'],
    ['2-3 cloves garlic', '2 - 3 cloves garlic'],
    ['2–3 sprigs thyme', '2 - 3 sprigs thyme'],
    ['1/2-1 tsp chili flakes', '1/2 - 1 tsp chili flakes'],
    ['salt & pepper', 'salt and pepper'],
    ['15-ounce can beans', '15-ounce can beans'],
    ['2\tcups rice', '2 cups rice'],
    ['100g/3½oz plain flour', '100 g plain flour'],
    ['250ml/8 fl oz/1 cup cream', '250 ml cream'],
    ['2 tbsp butter ((melted))', '2 tbsp butter (melted)'],
    ['1 cup flour (, sifted)', '1 cup flour (sifted)'],
    ['2 cloves garlic (minced (or pressed))', '2 cloves garlic (minced or pressed)'],
    ['1 tbsp dill ( chopped )', '1 tbsp dill (chopped)'],
    ['1 tsp salt ()', '1 tsp salt'],
    ['1 (14 oz', '1 (14 oz)'],
    ['1 onion ,diced', '1 onion, diced'],
    ['1 cup sugar; sifted', '1 cup sugar, sifted'],
    [',1 cup flour,', '1 cup flour'],
    ['1" piece ginger', '1 inch piece ginger'],
    ['2″ piece ginger', '2 inch piece ginger'],
    ['"good" olive oil', '"good" olive oil'],
  ])('cleans %j', (raw, clean) => {
    expect(cleanLine(raw)).toBe(clean);
  });
});

describe('dropParentheses', () => {
  it.each([
    'onion (large) diced',
    'a (b (c) d) e',
    '((x)',
    'x) (y',
    '()(())',
    'no brackets',
    '(',
    '',
  ])('matches the pattern it replaces on %j', (text) => {
    expect(dropParentheses(text)).toBe(text.replace(/\([^)]*\)/g, ' '));
  });

  it('keeps the tail of a nested group, as before', () => {
    expect(dropParentheses('a (b (c) d) e')).toBe('a   d) e');
  });

  it('takes one pass over a long run of "("', () => {
    const run = '('.repeat(200_000);
    const start = performance.now();
    expect(dropParentheses(run)).toBe(run);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
