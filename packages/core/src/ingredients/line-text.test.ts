import { describe, expect, it } from 'vitest';
import { buildLineText, formatAmountRange, writtenAmount, type LineFields } from './line-text';
import { parseIngredientLine } from './parse';
import { singularizePhrase } from './singular';

const fields = (over: Partial<LineFields>): LineFields => ({
  quantity: null,
  quantityMax: null,
  unit: null,
  item: null,
  note: null,
  ...over,
});

describe('writtenAmount', () => {
  it.each([
    [2, '2'],
    [1.5, '1 1/2'],
    [0.5, '1/2'],
    [0.25, '1/4'],
    [2.999, '3'],
    [0.35, '0.35'],
    [400, '400'],
  ])('%s -> %s', (value, text) => {
    expect(writtenAmount(value)).toBe(text);
  });
});

describe('formatAmountRange', () => {
  it.each([
    [null, null, ''],
    [2, null, '2'],
    [2, 2, '2'],
    [3, 4, '3-4'],
    [0.5, 1, '1/2-1'],
  ])('%s %s -> %s', (q, max, text) => {
    expect(formatAmountRange(q, max)).toBe(text);
  });
});

describe('buildLineText', () => {
  it.each([
    [
      fields({ quantity: 2, unit: 'can', item: 'chickpeas', note: 'drained' }),
      '2 tins chickpeas, drained',
    ],
    [fields({ quantity: 1, unit: 'can', item: 'tomatoes' }), '1 tin tomatoes'],
    [fields({ quantity: 200, unit: 'g', item: 'flour' }), '200 g flour'],
    [fields({ quantity: 3, quantityMax: 4, unit: 'clove', item: 'garlic' }), '3-4 cloves garlic'],
    [fields({ quantity: 2, item: 'eggs' }), '2 eggs'],
    [fields({ item: '  salt ', note: 'to taste' }), 'salt, to taste'],
    [fields({ note: 'a handful' }), 'a handful'],
    [fields({}), ''],
  ])('%j -> %s', (input, text) => {
    expect(buildLineText(input)).toBe(text);
  });

  it.each([
    fields({ quantity: 2, unit: 'can', item: 'chickpeas', note: 'drained' }),
    fields({ quantity: 1.5, unit: 'cup', item: 'flour' }),
    fields({ quantity: 200, unit: 'g', item: 'butter', note: 'softened' }),
    fields({ quantity: 2, item: 'eggs' }),
  ])('the parser reads %j back', (input) => {
    const parsed = parseIngredientLine(buildLineText(input));
    expect(parsed.quantity).toBe(input.quantity);
    expect(parsed.unit).toBe(input.unit);
    expect(parsed.item).toBe(singularizePhrase(input.item ?? ''));
  });
});
