import { parseIngredientBlock } from '@beryl/core';
import { describe, expect, it } from 'vitest';
import { headingLine, HEADING_MAX } from './heading';
import { ingredientsToText } from '../recipes/ingredients-text';

describe('headingLine', () => {
  it.each([
    ['For the sauce:', 'For the sauce:'],
    ['Sauce', 'Sauce:'],
    ['  topping  ', 'Topping:'],
    ['For the Dressing', 'For the Dressing'],
  ])('writes %j as a heading', (text, expected) => {
    expect(headingLine(text)).toBe(expected);
  });

  it.each([[''], ['   '], ['x'.repeat(HEADING_MAX + 1)], ['two\nlines']])(
    'cannot make %j a heading',
    (text) => {
      expect(headingLine(text)).toBeNull();
    },
  );

  it('puts the lines after it in its section when the recipe is read again', () => {
    const lines = [
      { position: 0, section: null, original_text: '1 onion' },
      { position: 1, section: null, original_text: headingLine('Sauce')! },
      { position: 2, section: null, original_text: '2 tomatoes' },
    ];
    const rows = parseIngredientBlock(ingredientsToText(lines));
    expect(rows.map((row) => [row.originalText, row.section])).toEqual([
      ['1 onion', null],
      ['2 tomatoes', 'sauce'],
    ]);
  });
});
