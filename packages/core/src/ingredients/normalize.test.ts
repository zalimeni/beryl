import { describe, expect, it } from 'vitest';
import { cleanLine } from './normalize';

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
  ])('cleans %j', (raw, clean) => {
    expect(cleanLine(raw)).toBe(clean);
  });
});
