import { describe, expect, it } from 'vitest';
import { parseServings } from './servings';

describe('parseServings', () => {
  it.each([
    [4, 4],
    [4.9, 4],
    ['4', 4],
    [' 12 ', 12],
    ['4 servings', 4],
    ['Makes 6', 6],
    ['Serves 8 people', 8],
    ['6-8 servings', 6],
    ['24 cookies', 24],
    ['1 loaf', 1],
    [['4', '4 servings'], 4],
    [['serves', '6 people'], 6],
    [['Makes 10 cups', '10'], 10],
    [{ '@type': 'QuantitativeValue', value: 3 }, 3],
    [1000, 1000],
  ])('reads %j as %d', (input, expected) => {
    expect(parseServings(input)).toBe(expected);
  });

  it.each([
    undefined,
    null,
    '',
    'a few',
    0,
    '0 servings',
    -3,
    1001,
    '1200 calories',
    Number.NaN,
    Number.POSITIVE_INFINITY,
    [],
    ['many', 'few'],
    {},
    true,
  ])('gives null for %j', (input) => {
    expect(parseServings(input)).toBeNull();
  });
});
