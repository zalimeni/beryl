import { describe, expect, it } from 'vitest';
import { firstLetter, SWATCH_COUNT, swatchNumber } from './swatch';

describe('firstLetter', () => {
  it.each([
    ['Tomato soup', 'T'],
    ['tomato soup', 'T'],
    ['  lemon cake', 'L'],
    ['"Quoted" stew', 'Q'],
    ['7-layer dip', '7'],
    ['Éclair', 'É'],
    ['鍋料理', '鍋'],
    ['***', '#'],
    ['', '#'],
  ])('%j gives %j', (title, expected) => {
    expect(firstLetter(title)).toBe(expected);
  });
});

describe('swatchNumber', () => {
  it.each(['Tomato soup', 'Lemon cake', '', 'A', '鍋料理', 'x'.repeat(500)])(
    'stays in range for %j',
    (title) => {
      const number = swatchNumber(title);
      expect(Number.isInteger(number)).toBe(true);
      expect(number).toBeGreaterThanOrEqual(1);
      expect(number).toBeLessThanOrEqual(SWATCH_COUNT);
    },
  );

  it('gives the same title the same colour', () => {
    expect(swatchNumber('Tomato soup')).toBe(swatchNumber('Tomato soup'));
  });

  it('ignores case', () => {
    expect(swatchNumber('TOMATO SOUP')).toBe(swatchNumber('tomato soup'));
  });

  it('uses every colour across a spread of titles', () => {
    const seen = new Set(['A', 'B', 'C', 'D', 'E'].map((title) => swatchNumber(title)));
    expect(seen.size).toBe(SWATCH_COUNT);
  });
});
