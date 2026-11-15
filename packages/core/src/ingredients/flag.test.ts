import { describe, expect, it } from 'vitest';
import { flagReasons, needsReview, type FlagInput } from './flag';

const line = (originalText: string, fields: Partial<FlagInput> = {}): FlagInput => ({
  originalText,
  isSectionHeader: false,
  quantity: null,
  quantityMax: null,
  unit: null,
  item: null,
  ...fields,
});

describe('flagReasons', () => {
  it.each([
    ['no-item', line('2 cups', { quantity: 2, unit: 'cup' })],
    ['digit-in-item', line('1/0 cup salt', { item: '1/0 cup salt' })],
    ['bad-quantity', line('0 cups flour', { quantity: 0, unit: 'cup', item: 'flour' })],
    ['bad-quantity', line('1-1/2 cups', { quantity: 1, quantityMax: 0.5, unit: 'cup', item: 'a' })],
    ['quantity-missing', line('2 cups flour', { item: '2 cups flour' })],
    ['quantity-missing', line('a lemon', { item: 'a lemon' })],
    ['quantity-missing', line('Butter (1/2 cup)', { item: 'butter' })],
    ['quantity-missing', line('Eggs (3)', { item: 'eggs' })],
    ['unknown-unit', line('2 tb butter', { quantity: 2, item: 'tb butter' })],
    ['unknown-unit', line('1 inch ginger', { quantity: 1, item: 'inch ginger' })],
    ['unknown-unit', line('2 ears corn', { quantity: 2, item: 'ears corn' })],
    ['alternative', line('butter or oil', { item: 'butter or oil' })],
    ['alternative', line('salt/pepper', { item: 'salt/pepper' })],
    [
      'alternative',
      line('1 tbsp honey or maple syrup', {
        quantity: 1,
        unit: 'tbsp',
        item: 'honey',
        note: 'or maple syrup',
      }),
    ],
    [
      'alternative',
      line('1 cup fresh or frozen', { quantity: 1, unit: 'cup', item: 'fresh', note: 'or frozen' }),
    ],
    ['multi-item', line('salt and pepper', { item: 'salt and pepper' })],
    ['multi-item', line('Spices: cumin, paprika, salt', { item: 'spices' })],
    ['multi-item', line('Sauce: 1 tbsp soy sauce, 1 tbsp honey', { item: 'sauce' })],
    [
      'compound-amount',
      line('1 cup plus 2 tbsp flour', { quantity: 1, unit: 'cup', item: 'flour' }),
    ],
    ['compound-amount', line('1 cup + 2 tbsp flour', { quantity: 1, unit: 'cup', item: 'flour' })],
    ['compound-amount', line('1 lb 2 oz potatoes', { quantity: 1, unit: 'lb', item: 'potato' })],
  ] as const)('fires %s for %j', (reason, input) => {
    expect(flagReasons(input)).toContain(reason);
    expect(needsReview(input)).toBe(true);
  });

  it.each([
    line('2 cups flour', { quantity: 2, unit: 'cup', item: 'flour' }),
    line('1 or 2 jalapenos', { quantity: 1, quantityMax: 2, item: 'jalapeno' }),
    line('6 corn tortillas', { quantity: 6, item: 'corn tortilla' }),
    line('1 cup (240 ml) milk', { quantity: 1, unit: 'cup', item: 'milk' }),
    line('1 can chickpeas', { quantity: 1, unit: 'can', item: 'chickpea' }),
    line('2 x 400g cans tomatoes', { quantity: 2, unit: 'can', item: 'tomato' }),
    line('salt', { item: 'salt' }),
    line('a few sprigs thyme', { unit: 'sprig', item: 'thyme' }),
    line('several basil leaves', { item: 'basil leaf' }),
    line('a couple of cloves garlic', { unit: 'clove', item: 'garlic' }),
    line('Ground beef (80/20)', { item: 'ground beef' }),
    line('1 cup butter (or margarine)', { quantity: 1, unit: 'cup', item: 'butter' }),
    line('2 tbsp butter, or oil', { quantity: 2, unit: 'tbsp', item: 'butter' }),
    line('1 cup half and half', { quantity: 1, unit: 'cup', item: 'half and half' }),
    line('2 tbsp butter or oil', { quantity: 2, unit: 'tbsp', item: 'butter', note: 'or oil' }),
    line('salt, or to taste', { item: 'salt', note: 'or to taste' }),
    line('2 cups stock or water', { quantity: 2, unit: 'cup', item: 'stock', note: 'or water' }),
  ])('accepts %j', (input) => {
    expect(flagReasons(input)).toEqual([]);
  });

  it('never flags a section header', () => {
    expect(flagReasons(line('For the sauce:', { isSectionHeader: true }))).toEqual([]);
  });

  it('reads the original text, not the parser', () => {
    // Any parse result works, as long as it has the fields: here a hand-made one.
    const handMade = line('3 / 0 cups sugar', { quantity: 3, unit: 'cup', item: 'sugar' });
    expect(flagReasons(handMade)).toEqual([]);
  });
});
