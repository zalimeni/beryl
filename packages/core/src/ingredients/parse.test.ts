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
      ['1 (14.5 oz) can diced tomatoes', 1, 'can', 'diced tomato', { quantity: 14.5, unit: 'oz' }],
      ['15 oz can black beans', 1, 'can', 'black bean', { quantity: 15, unit: 'oz' }],
      ['400g tin chickpeas', 1, 'can', 'chickpea', { quantity: 400, unit: 'g' }],
      ['1 can (14 to 16 oz) black beans', 1, 'can', 'black bean', { quantity: 14, unit: 'oz' }],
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

  describe('round 2 shapes', () => {
    const rows2: Row[] = [
      // The amount comes after the item.
      ['Butter ½ cup', 0.5, null, 'cup', 'butter', null],
      ['Onion 2, chopped', 2, null, null, 'onion', 'chopped'],
      ['Sugar - 1 tbsp', 1, null, 'tbsp', 'sugar', null],
      ['Salt: 1 tsp', 1, null, 'tsp', 'salt', null],
      ['Tomatoes, 3 large', 3, null, null, 'tomato', 'large'],
      ['Garlic 4 cloves minced', 4, null, 'clove', 'garlic', 'minced'],
      ['Green chillies 2-3', 2, 3, null, 'green chilly', null],
      // A line that only ends in a number is not read as item, then amount.
      ['Serves 4', null, null, null, 'serves 4', null],
      ['Ground beef, 80/20', null, null, null, 'ground beef', '80/20'],
      ['Cheese slices, 2 per sandwich', null, null, null, 'cheese slice', '2 per sandwich'],
      // Notes in parentheses.
      ['2 tbsp butter ((melted))', 2, null, 'tbsp', 'butter', 'melted'],
      ['1 cup flour (, sifted)', 1, null, 'cup', 'flour', 'sifted'],
      ['1 lb ground beef (85% lean)', 1, null, 'lb', 'ground beef', '85% lean'],
      ['Butter (1/2 cup)', null, null, null, 'butter', '1/2 cup'],
      // No quantity.
      ['Water, as needed', null, null, null, 'water', 'as needed'],
      ['a few drops of vanilla', null, null, 'drop', 'vanilla', 'a few'],
      ['A little olive oil', null, null, null, 'olive oil', 'a little'],
      ['a drizzle of honey', 1, null, 'drizzle', 'honey', null],
      // Unit-like words.
      ['4 fillets salmon', 4, null, 'fillet', 'salmon', null],
      ['2 thick slices bread', 2, null, 'slice', 'bread', 'thick'],
      ['3 big handfuls spinach', 3, null, 'handful', 'spinach', 'big'],
      // A preparation word at the end, with no comma.
      ['2 cloves garlic minced', 2, null, 'clove', 'garlic', 'minced'],
      ['3 carrots peeled and sliced', 3, null, null, 'carrot', 'peeled and sliced'],
      ['1 egg lightly beaten', 1, null, null, 'egg', 'lightly beaten'],
      ['2 chicken breasts cut into cubes', 2, null, null, 'chicken breast', 'cut into cubes'],
      // Ranges.
      ['one to two tablespoons honey', 1, 2, 'tbsp', 'honey', null],
      ['two or three cloves garlic', 2, 3, 'clove', 'garlic', null],
      ['1-2 cm piece fresh ginger', 1, null, 'piece', 'fresh ginger', '1-2 cm'],
      // Product form: it stays in the item with a container, and is a note without one.
      ['1 can diced tomatoes', 1, null, 'can', 'diced tomato', null],
      ['2 cups diced tomatoes', 2, null, 'cup', 'tomato', 'diced'],
      ['1 jar minced garlic', 1, null, 'jar', 'minced garlic', null],
      ['1 tsp crushed red pepper flakes', 1, null, 'tsp', 'crushed red pepper flake', null],
      // Word numbers and lengths.
      ['one and a half cups flour', 1.5, null, 'cup', 'flour', null],
      ['a quarter cup honey', 0.25, null, 'cup', 'honey', null],
      ['1.5 inch ginger', 1, null, 'piece', 'ginger', '1.5 inch'],
      // Alternatives with their own amount, and labels.
      ['1 cup butter or 3/4 cup oil', 1, null, 'cup', 'butter', 'or 3/4 cup oil'],
      ['Sauce: 2 tbsp soy sauce', 2, null, 'tbsp', 'soy sauce', 'sauce'],
      // Inline alternatives: the first option is the item, the rest is the note.
      ['2 tbsp butter or oil', 2, null, 'tbsp', 'butter', 'or oil'],
      ['1 cup fresh or frozen peas', 1, null, 'cup', 'fresh pea', 'or frozen peas'],
      ['1 cup chopped walnuts or pecans', 1, null, 'cup', 'walnut', 'chopped, or pecans'],
      ['1 tbsp honey or maple syrup', 1, null, 'tbsp', 'honey', 'or maple syrup'],
      ['butter or oil, for the pan', null, null, null, 'butter', 'or oil, for the pan'],
      // A unit after the item, and a spice that is also a unit word.
      ['5 garlic cloves, minced', 5, null, 'clove', 'garlic', 'minced'],
      ['4 whole fresh thyme sprigs', 4, null, 'sprig', 'fresh thyme', 'whole'],
      ['4 celery stalks', 4, null, 'stalk', 'celery', null],
      ['2 pork spare ribs', 2, null, null, 'pork spare rib', null],
      ['2 bay leaves', 2, null, null, 'bay leaf', null],
      ['3 whole cloves', 3, null, null, 'whole clove', null],
      ['Cloves 3-4', 3, 4, null, 'clove', null],
      [
        '1 cup flour, sifted (plus more for dusting)',
        1,
        null,
        'cup',
        'flour',
        'sifted plus more for dusting',
      ],
      ['1/2 cup cocoa powder*', 0.5, null, 'cup', 'cocoa powder', null],
      // Notes that were missed, an equal amount after "or", and a size with no number.
      ['2 red peppers, deseeded and sliced', 2, null, null, 'red pepper', 'deseeded and sliced'],
      ['1 cup hot water', 1, null, 'cup', 'water', 'hot'],
      ['1/2 cup warm milk', 0.5, null, 'cup', 'milk', 'warm'],
      ['1 tbsp hot sauce', 1, null, 'tbsp', 'hot sauce', null],
      ['2 hot dogs', 2, null, null, 'hot dog', null],
      ['1 cup or (240 ml) milk', 1, null, 'cup', 'milk', null],
      ['1 can good-quality crushed tomatoes', 1, null, 'can', 'crushed tomato', 'good-quality'],
      ['small bunch of carrots', 1, null, 'bunch', 'carrot', 'small'],
      ['large handful of spinach', 1, null, 'handful', 'spinach', 'large'],
    ];

    it.each(rows2)('parses %j', (raw, quantity, quantityMax, unit, item, note) => {
      expect(parseIngredientLine(raw)).toMatchObject({ quantity, quantityMax, unit, item, note });
    });

    it('keeps a package size next to its range as a note', () => {
      expect(parseIngredientLine('1 (14- to 16-ounce) package firm tofu')).toMatchObject({
        quantity: 1,
        unit: 'package',
        item: 'firm tofu',
        packageSize: { quantity: 14, unit: 'oz' },
        note: '14- to 16-ounce',
      });
    });
  });

  describe('review flags', () => {
    it.each([
      ['1 cup flour', []],
      ['butter or olive oil', ['alternative']],
      ['butter or oil', []],
      ['2 tbsp finely slivered chives', ['leftover-words']],
      ['2 tbsp toasted sesame oil', []],
      ['1/2 of a lemon', []],
      ['1 lg onion', []],
      ['1 cup flour sifted twice', ['leftover-words']],
      ['1 cup spinach wilted', ['leftover-words']],
      ['1 bunch of carrots', []],
      ['2 tbsp butter softened to room temperature', ['leftover-words']],
      ['1 can diced tomatoes', []],
      ['1 tbsp freshly ground black pepper', []],
      ['1 cup milk or cream', []],
      ['1 cup fresh or frozen peas', []],
      ['1 cup chicken or vegetable broth', []],
      ['1 cup olive or vegetable oil', ['alternative']],
      ['salt and/or pepper', ['alternative', 'multi-item']],
      ['1 cup plus 2 tbsp flour', ['compound-amount']],
      ['2 ears corn, shucked', []],
      ['2 jiggers whiskey', ['unknown-unit']],
      ['0 cups flour', ['bad-quantity']],
      ['1/0 cup salt', ['digit-in-item', 'quantity-missing']],
      ['', ['no-item']],
      ['a few leaves basil', []],
      ['Butter (1/2 cup)', ['quantity-missing']],
      ['Spices: cumin, paprika, salt', ['multi-item']],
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

describe('round 4 shapes', () => {
  const rows4: Row[] = [
    ['2 Roma or plum tomatoes', 2, null, null, 'roma tomato', 'or plum tomatoes'],
    [
      '1 tsp Dijon or whole grain mustard',
      1,
      null,
      'tsp',
      'dijon mustard',
      'or whole grain mustard',
    ],
    ['2 tbsp Honey Or Maple Syrup', 2, null, 'tbsp', 'honey', 'or Maple Syrup'],
    ['Honey or maple syrup', null, null, null, 'honey', 'or maple syrup'],
    ['1 tbsp toasted sesame oil', 1, null, 'tbsp', 'toasted sesame oil', null],
    ['1 cup toasted pecans', 1, null, 'cup', 'pecan', 'toasted'],
    ['2 tbsp melted coconut oil', 2, null, 'tbsp', 'coconut oil', 'melted'],
    ['1/2 of a red onion', 0.5, null, null, 'red onion', null],
    ['1/2 of a 15-ounce can black beans', 0.5, null, 'can', 'black bean', null],
    ['1 T. olive oil', 1, null, 'tbsp', 'olive oil', null],
    ['2 t salt', 2, null, 'tsp', 'salt', null],
    ['1 med onion', 1, null, null, 'onion', 'med'],
    ['4 bacon slices', 4, null, 'slice', 'bacon', null],
    ['1 fennel bulb', 1, null, 'bulb', 'fennel', null],
    ['More parsley, to serve', null, null, null, 'parsley', 'more, to serve'],
    ['optional - chili flakes', null, null, null, 'chili flake', 'optional'],
    ['salt + pepper', null, null, null, 'salt and pepper', null],
    ['1 cup + 2 tbsp flour', 1, null, 'cup', 'flour', '+ 2 tbsp'],
    ['1/2 cup dry, unoaked white wine', 0.5, null, 'cup', 'dry unoaked white wine', null],
    ['1 lb chicken, cut into strips', 1, null, 'lb', 'chicken', 'cut into strips'],
    ['2 cups white, divided', 2, null, 'cup', 'white', 'divided'],
    ['1 tsp heaped cumin', 1, null, 'tsp', 'cumin', 'heaped'],
    ['4 poached eggs', 4, null, null, 'egg', 'poached'],
    ['1" piece ginger, grated', 1, null, 'piece', 'ginger', '1 inch, grated'],
    ['2 tbsp butter + 1 tbsp oil', 2, null, 'tbsp', 'butter', '+ 1 tbsp oil'],
  ];

  it.each(rows4)('parses %j', (raw, quantity, quantityMax, unit, item, note) => {
    expect(parseIngredientLine(raw)).toMatchObject({ quantity, quantityMax, unit, item, note });
  });

  it('keeps a comma list behind a label when a comma joins two adjectives', () => {
    expect(parseIngredientLine('optional: 1/2 cup dry, unoaked white wine')).toMatchObject({
      quantity: 0.5,
      unit: 'cup',
      item: 'dry unoaked white wine',
      note: 'optional',
    });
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
