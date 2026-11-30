import { describe, expect, it } from 'vitest';
import { componentParts, findComponent } from './component';
import { parseIngredientBlock } from './parse';
import { toRecipeIngredientRows } from './rows';

const sauce = componentParts({ sectionNames: ['sauce', null] });
const withRecipe = componentParts({
  sectionNames: [],
  steps: ['Spoon over the chimichurri and serve.', 'Rest the steak.'],
  componentTitles: ['Chimichurri', 'Pickled onions'],
});

describe('findComponent: section headings', () => {
  it.each([
    'all of the sauce',
    'the sauce',
    '1 portion of the sauce from above',
    'sauce (see below)',
    'sauce, from above',
    'reserved sauce',
    'prepared sauce',
    'The Sauce',
    'half of the sauce, divided',
    '2 tbsp of the sauce',
    'the sauces',
    'the sauce mixture',
    'all of the sauce mixture',
    'the sauce ingredients',
    'the sauce ingredients, divided',
    'your sauce mixture',
    'sauce mixture from above',
    'the above',
    'all of the above',
    '1 portion of the above',
    'above',
  ])('%s refers to the sauce', (line) => {
    expect(findComponent(line, sauce)).toBe('sauce');
  });

  it.each([
    '1 jar pasta sauce',
    'pasta sauce',
    '2 tbsp soy sauce',
    'sauce',
    'the soy sauce',
    'soy sauce mixture',
    'soy sauce ingredients',
    'the sauce mix',
    'sauce mix',
    'the mixture',
    'ingredients',
    'mix',
    'the gravy',
    '1 onion',
    'the',
    '',
  ])('%s is a plain ingredient', (line) => {
    expect(findComponent(line, sauce)).toBeNull();
  });

  it('finds nothing when the recipe has no parts', () => {
    expect(findComponent('all of the sauce', componentParts({ sectionNames: [null] }))).toBeNull();
  });
});

describe('findComponent: mix and mixture', () => {
  const stuff = componentParts({
    sectionNames: [
      'sauce',
      'taco seasoning',
      'cake',
      'Spice mix',
      'Dry ingredients',
      'Sauce mixture',
    ],
  });
  it.each([
    '1 box cake mix',
    'pancake mix',
    'taco seasoning mix',
    'cornbread mix',
    'gravy mix',
    'trail mix',
    'cake mix',
  ])('%s is bought', (line) => {
    expect(findComponent(line, stuff)).toBeNull();
  });

  it.each([
    ['the spice mix', 'Spice mix'],
    ['the dry ingredients', 'Dry ingredients'],
    ['the sauce mixture', 'Sauce mixture'],
    ['all of the sauce mixture', 'Sauce mixture'],
    ['the taco seasoning', 'taco seasoning'],
  ])('%s is the heading as written', (line, want) => {
    expect(findComponent(line, stuff)).toBe(want);
  });

  it('"the above" means the heading before the line', () => {
    const parts = componentParts({ sectionNames: ['sauce', 'filling', 'assembly'] });
    expect(findComponent('all of the above', parts, 'filling')).toBe('sauce');
    expect(findComponent('all of the above', parts, 'assembly')).toBe('filling');
    expect(findComponent('all of the above', parts, 'sauce')).toBeNull();
    expect(findComponent('all of the above', parts, null)).toBeNull();
    expect(findComponent('all of the above', parts)).toBe('assembly');
  });
});

describe('findComponent: bare "ingredients" and "mixture"', () => {
  const parts = componentParts({ sectionNames: ['Sauce', 'Cake', 'Spice mix'] });
  it.each([
    ['sauce ingredients', 'Sauce'],
    ['cake mixture', 'Cake'],
    ['Sauce Ingredients', 'Sauce'],
    ['all of the cake mixture', 'Cake'],
    // "mixture" may stand for a heading that says "mix", with or without a leader.
    ['the spice mixture', 'Spice mix'],
    ['spice mixture', 'Spice mix'],
  ])('%s is %s', (line, want) => {
    expect(findComponent(line, parts)).toBe(want);
  });

  it.each([
    'cake mix', // "mix" is a product word and needs a leader
    'sauce mix',
    'spice ingredients', // no heading "Spice"
    'taco ingredients',
    'pancake mixture',
  ])('%s stays bought', (line) => {
    expect(findComponent(line, parts)).toBeNull();
  });

  it('matches a component recipe title bare', () => {
    expect(findComponent('chimichurri ingredients', withRecipe)).toBe('Chimichurri');
  });
});

it('does not read "the above" when the recipe has no section', () => {
  expect(findComponent('the above', componentParts({ sectionNames: [null] }))).toBeNull();
});

describe('findComponent: component recipes named in the method', () => {
  it.each(['the chimichurri', '1 portion chimichurri', 'chimichurri (see below)'])('%s', (line) => {
    expect(findComponent(line, withRecipe)).toBe('Chimichurri');
  });

  it.each(['1 jar chimichurri', '2 tbsp pickled onions'])('%s is bought', (line) => {
    expect(findComponent(line, withRecipe)).toBeNull();
  });

  it('ignores a component recipe that the method does not name', () => {
    expect(findComponent('the pickled onions', withRecipe)).toBeNull();
  });
});

describe('save rows', () => {
  const rows = (text: string) => {
    const parsed = parseIngredientBlock(text);
    return toRecipeIngredientRows(
      parsed,
      parsed.map(() => ({ id: null, method: 'none' as const })),
    );
  };

  it('does not flag a line that names a section as an unknown ingredient', () => {
    const [chicken, line, jar] = rows(
      'For the sauce:\n2 tbsp butter\nall of the sauce\n1 jar pasta sauce',
    );
    expect(chicken?.needs_review).toBe(true); // unmatched, as before
    expect(line?.needs_review).toBe(false);
    expect(line?.flag_only_unmatched).toBe(false);
    expect(jar?.needs_review).toBe(true);
    expect(jar?.flag_only_unmatched).toBe(true);
  });

  it('still flags a "the X" line when no heading names X', () => {
    const [line] = rows('the sauce');
    expect(line?.needs_review).toBe(true);
  });
});
