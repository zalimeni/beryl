import { describe, expect, it } from 'vitest';
import { parseIngredientBlock, parseIngredientLine } from './parse';

type Row = [
  raw: string,
  quantity: number | null,
  quantityMax: number | null,
  unit: string | null,
  item: string | null,
  note: string | null,
];

describe('parseIngredientLine', () => {
  const rows: Row[] = [
    ['2 cups all-purpose flour', 2, null, 'cup', 'all-purpose flour', null],
    ['1 1/2 cups milk', 1.5, null, 'cup', 'milk', null],
    ['1½ cups flour', 1.5, null, 'cup', 'flour', null],
    ['1-1/2 cups sugar', 1.5, null, 'cup', 'sugar', null],
    ['1 and 1/2 cups rice', 1.5, null, 'cup', 'rice', null],
    ['1⁄2 cup oats', 0.5, null, 'cup', 'oats', null],
    ['.5 tsp salt', 0.5, null, 'tsp', 'salt', null],
    ['2-3 cloves garlic', 2, 3, 'clove', 'garlic', null],
    ['2 to 3 cups spinach', 2, 3, 'cup', 'spinach', null],
    ['2–3 sprigs thyme', 2, 3, 'sprig', 'thyme', null],
    ['1 or 2 jalapenos', 1, 2, null, 'jalapeno', null],
    ['2-2 cups flour', 2, null, 'cup', 'flour', null],
    ['2 eggs', 2, null, null, 'egg', null],
    ['2 cherry tomatoes', 2, null, null, 'cherry tomato', null],
    ['1 large onion, diced', 1, null, null, 'onion', 'large, diced'],
    ['2 cups chopped onion', 2, null, 'cup', 'onion', 'chopped'],
    ['1 tbsp freshly grated ginger', 1, null, 'tbsp', 'ginger', 'freshly grated'],
    ['2 cups peeled and diced potatoes', 2, null, 'cup', 'potato', 'peeled and diced'],
    ['4 boneless, skinless chicken thighs', 4, null, null, 'chicken thigh', 'boneless, skinless'],
    ['2 tbsp olive oil, divided', 2, null, 'tbsp', 'olive oil', 'divided'],
    ['1 tsp salt (optional)', 1, null, 'tsp', 'salt', 'optional'],
    ['salt, to taste', null, null, null, 'salt', 'to taste'],
    ['oil for greasing the pan', null, null, null, 'oil', 'for greasing the pan'],
    ['500g chicken breast', 500, null, 'g', 'chicken breast', null],
    ['25 g/1 oz butter', 25, null, 'g', 'butter', null],
    ['8 fl. oz. cream', 8, null, 'fl oz', 'cream', null],
    ['1 cup (240 ml) milk', 1, null, 'cup', 'milk', null],
    ['a pinch of salt', 1, null, 'pinch', 'salt', null],
    ['pinch of nutmeg', 1, null, 'pinch', 'nutmeg', null],
    ['half an onion', 0.5, null, null, 'onion', null],
    ['two cloves garlic', 2, null, 'clove', 'garlic', null],
    ['1 dozen eggs', 1, null, 'dozen', 'egg', null],
    ['- 1 cup flour', 1, null, 'cup', 'flour', null],
    ['1 cup plus 2 tbsp flour', 1, null, 'cup', 'flour', 'plus 2 tbsp'],
    ['1 lb 2 oz potatoes', 1, null, 'lb', 'potato', '2 oz'],
    ['2 tablespoons of sugar', 2, null, 'tbsp', 'sugar', null],
    ['about 2 cups broth', 2, null, 'cup', 'broth', 'about'],
    ['juice of 1 lemon', 1, null, null, 'lemon', 'juice'],
    ['zest and juice of 2 limes', 2, null, null, 'lime', 'zest and juice'],
    ['a few sprigs fresh thyme', null, null, 'sprig', 'fresh thyme', 'a few'],
    ['1-inch piece fresh ginger, grated', 1, null, 'piece', 'fresh ginger', '1-inch, grated'],
    ['3 ribs celery, thinly sliced', 3, null, 'rib', 'celery', 'thinly sliced'],
    ['1 block firm tofu', 1, null, 'block', 'firm tofu', null],
    ['salt & pepper', null, null, null, 'salt and pepper', null],
    ['1 tsp each salt and pepper', 1, null, 'tsp', 'salt and pepper', 'each'],
  ];

  it.each(rows)('parses %j', (raw, quantity, quantityMax, unit, item, note) => {
    expect(parseIngredientLine(raw)).toMatchObject({
      originalText: raw,
      isSectionHeader: false,
      quantity,
      quantityMax,
      unit,
      item,
      note,
    });
  });

  describe('package sizes', () => {
    it.each([
      ['1 (14 oz) can chickpeas, drained', 1, 'can', 'chickpea', { quantity: 14, unit: 'oz' }],
      ['1 can (15 oz) black beans', 1, 'can', 'black bean', { quantity: 15, unit: 'oz' }],
      ['2 cans (15 oz each) chickpeas', 2, 'can', 'chickpea', { quantity: 15, unit: 'oz' }],
      ['1 15-ounce can black beans', 1, 'can', 'black bean', { quantity: 15, unit: 'oz' }],
      ['one 14-oz can tomatoes', 1, 'can', 'tomato', { quantity: 14, unit: 'oz' }],
      ['1 x 400g tin coconut milk', 1, 'can', 'coconut milk', { quantity: 400, unit: 'g' }],
      ['2 x 400g cans tomatoes', 2, 'can', 'tomato', { quantity: 400, unit: 'g' }],
      [
        '1 (750 ml) bottle dry white wine',
        1,
        'bottle',
        'dry white wine',
        { quantity: 750, unit: 'ml' },
      ],
      ['2 (6-ounce) salmon fillets', 2, null, 'salmon fillet', { quantity: 6, unit: 'oz' }],
      ['1 (14.5 oz) can diced tomatoes', 1, 'can', 'tomato', { quantity: 14.5, unit: 'oz' }],
    ] as const)('reads the size in %j', (raw, quantity, unit, item, packageSize) => {
      expect(parseIngredientLine(raw)).toMatchObject({ quantity, unit, item, packageSize });
    });

    it.each([
      '1 cup (240 ml) milk',
      '1 stick (113 g) butter',
      '1 cup (2 sticks) butter',
      '2 cups flour',
      '1 cup flour (see note)',
    ])('has no package size in %j', (raw) => {
      expect(parseIngredientLine(raw).packageSize).toBeNull();
    });
  });

  describe('section headers', () => {
    it.each([
      ['For the sauce:', 'sauce'],
      ['FOR THE FILLING', 'filling'],
      ['For the quick pickled onions:', 'quick pickled onions'],
      ['Marinade:', 'marinade'],
      ['To serve:', 'to serve'],
      ['Toppings (optional):', 'toppings'],
    ])('reads %j as a header named %j', (raw, section) => {
      expect(parseIngredientLine(raw)).toMatchObject({
        isSectionHeader: true,
        section,
        quantity: null,
        unit: null,
        item: null,
        note: null,
        needsReview: false,
      });
    });

    it.each(['fresh basil, for serving', 'Salt for the pasta water', '1 cup flour', 'salt: 2 tsp'])(
      'does not read %j as a header',
      (raw) => {
        expect(parseIngredientLine(raw).isSectionHeader).toBe(false);
      },
    );
  });

  describe('review flags', () => {
    it.each([
      ['1 cup flour', []],
      ['butter or olive oil', ['alternative']],
      ['1 cup plus 2 tbsp flour', ['compound-amount']],
      ['2 ears corn, shucked', []],
      ['2 racks baby back ribs', ['unknown-unit']],
      ['0 cups flour', ['bad-quantity']],
      ['1/0 cup salt', ['digit-in-item', 'quantity-missing']],
      ['', ['no-item']],
      ['a few leaves basil', ['quantity-missing']],
    ])('reviews %j with %j', (raw, reasons) => {
      const parsed = parseIngredientLine(raw);
      expect(parsed.reviewReasons).toEqual(reasons);
      expect(parsed.needsReview).toBe(reasons.length > 0);
    });
  });

  it('never throws on odd input', () => {
    for (const raw of [
      '',
      '   ',
      '-',
      '()',
      '(',
      ')',
      '1',
      '1/0 cup salt',
      '💥',
      ',,,',
      '1 (14 oz',
      'x',
      '½',
      '⁄',
    ]) {
      expect(() => parseIngredientLine(raw), raw).not.toThrow();
    }
  });

  it('keeps the original text exactly', () => {
    expect(parseIngredientLine('  2 Cups  Sugar ').originalText).toBe('  2 Cups  Sugar ');
  });
});

describe('parseIngredientBlock', () => {
  const block = [
    '2 cups flour',
    '',
    'For the sauce:',
    '1 tbsp butter',
    '   ',
    '1 cup milk, warmed',
    'For the topping',
    '1/2 cup grated parmesan',
    '',
  ].join('\n');

  it('drops blank lines and header lines', () => {
    const lines = parseIngredientBlock(block);
    expect(lines.map((line) => line.originalText)).toEqual([
      '2 cups flour',
      '1 tbsp butter',
      '1 cup milk, warmed',
      '1/2 cup grated parmesan',
    ]);
    expect(lines.some((line) => line.isSectionHeader)).toBe(false);
  });

  it('sets the section on the lines under a header', () => {
    expect(parseIngredientBlock(block).map((line) => line.section)).toEqual([
      null,
      'sauce',
      'sauce',
      'topping',
    ]);
  });

  it('numbers ingredient lines from zero with no gaps', () => {
    expect(parseIngredientBlock(block).map((line) => line.position)).toEqual([0, 1, 2, 3]);
  });

  it('handles Windows line endings and indented lines', () => {
    const lines = parseIngredientBlock('  1 cup rice\r\n\r\n 2 eggs  \r\n');
    expect(lines.map((line) => line.originalText)).toEqual(['1 cup rice', '2 eggs']);
  });

  it('does not treat a title line as a section', () => {
    const lines = parseIngredientBlock('Ingredients:\n1 cup rice');
    expect(lines[0]?.section).toBeNull();
  });

  it('returns nothing for an empty block', () => {
    expect(parseIngredientBlock('')).toEqual([]);
    expect(parseIngredientBlock('\n\n  \n')).toEqual([]);
    expect(parseIngredientBlock('For the sauce:')).toEqual([]);
  });
});
