import { describe, expect, it } from 'vitest';
import {
  batchLabel,
  formatAmountText,
  roundAmount,
  scaleAmount,
  scaleLineText,
  servesText,
} from './scale';
import { parseIngredientLine } from './parse';

describe('roundAmount and formatAmountText', () => {
  it.each([
    [0.5, '½'],
    [0.25, '¼'],
    [0.125, '⅛'],
    [1 / 3, '⅓'],
    [2 / 3, '⅔'],
    [0.75, '¾'],
    [0.01, '⅛'],
    [1, '1'],
    [1.5, '1½'],
    [2.25, '2¼'],
    [2.34, '2⅓'],
    [2.9, '3'],
    [1.13, '1¼'],
    [1.12, '1'],
    [4.3, '4½'],
    [4.2, '4'],
    [9.74, '9½'],
    [62.5, '63'],
    [400, '400'],
  ])('%s reads %s', (value, expected) => {
    expect(formatAmountText(roundAmount(value))).toBe(expected);
  });
});

describe('scaleAmount', () => {
  it.each([
    [200, 2, 400],
    [200, 0.5, 100],
    [3, 0.5, 1.5],
    [1, 0.5, 0.5],
    [0.25, 0.5, 0.125],
    [1.5, 3, 4.5],
    [1 / 3, 2, 2 / 3],
    [2, 1, 2],
  ])('%s x %s is %s', (quantity, factor, expected) => {
    expect(scaleAmount(quantity, factor)).toBeCloseTo(expected, 6);
  });
});

describe('scaleLineText', () => {
  const scale = (text: string, factor: number) => {
    const p = parseIngredientLine(text);
    return scaleLineText(
      {
        originalText: text,
        quantity: p.quantity,
        quantityMax: p.quantityMax,
        unit: p.unit,
        item: p.item,
      },
      factor,
    );
  };

  it.each([
    ['200 g pasta', 2, '400 g pasta'],
    ['200 g pasta', 0.5, '100 g pasta'],
    ['200 g pasta', 1, '200 g pasta'],
    ['1 cup milk', 2, '2 cups milk'],
    ['2 cups milk', 0.5, '1 cup milk'],
    ['1 cup milk', 0.5, '½ cup milk'],
    ['½ cup milk', 3, '1½ cups milk'],
    ['1 1/2 cups flour', 2, '3 cups flour'],
    ['2-3 cloves garlic', 2, '4-6 cloves garlic'],
    ['1 tsp salt', 0.5, '½ tsp salt'],
    ['1 can chopped tomatoes', 2, '2 can chopped tomatoes'],
    ['salt and pepper', 2, 'salt and pepper'],
    ['a pinch of salt', 2, '2 pinches of salt'],
    ['1 large onion', 2, '2 large onions'],
    ['4 large eggs', 0.5, '2 large eggs'],
    ['2 eggs', 0.5, '1 egg'],
    ['1 cherry', 3, '3 cherries'],
  ])('%s at %s reads %s', (text, factor, expected) => {
    expect(scale(text, factor)).toBe(expected);
  });

  it('keeps the wording and marks a line whose amount is not first', () => {
    expect(
      scaleLineText(
        { originalText: 'pasta, 200 g', quantity: 200, quantityMax: null, unit: 'g' },
        2,
      ),
    ).toBe('pasta, 200 g (×2)');
  });
});

describe('servesText', () => {
  it.each([
    [4, 1, 'Serves 4'],
    [4, 2, 'Serves 4 · ×2 = 8'],
    [4, 0.5, 'Serves 4 · ×½ = 2'],
    [3, 0.5, 'Serves 3 · ×½ = 1½'],
    [null, 2, null],
    [null, 1, null],
  ])('servings %s at %s reads %s', (servings, batch, expected) => {
    expect(servesText(servings, batch)).toBe(expected);
  });

  it('labels the half chip', () => {
    expect(batchLabel(0.5)).toBe('½');
    expect(batchLabel(3)).toBe('3');
  });
});
