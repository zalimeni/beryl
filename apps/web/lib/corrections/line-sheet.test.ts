import { describe, expect, it } from 'vitest';
import {
  guessSplit,
  likelyMatches,
  parseSheet,
  parseSplit,
  previewText,
  sheetValues,
  splitAmount,
  type SheetValues,
} from './line-sheet';

const base: SheetValues = { amount: '', unit: '', ingredient: '', note: '', buyAs: '' };
const sheet = (over: Partial<SheetValues>): SheetValues => ({ ...base, ...over });

describe('splitAmount', () => {
  it.each([
    ['2', '2', ''],
    ['1 1/2', '1 1/2', ''],
    ['1/2', '1/2', ''],
    ['3-4', '3', '4'],
    ['3 – 4', '3', '4'],
    ['3 to 4', '3', '4'],
    ['', '', ''],
  ])('%s', (text, quantity, quantityMax) => {
    expect(splitAmount(text)).toEqual({ quantity, quantityMax });
  });
});

describe('previewText', () => {
  it.each([
    [
      sheet({ amount: '2', unit: 'can', ingredient: 'chickpeas', note: 'drained' }),
      '2 tins chickpeas, drained',
    ],
    [sheet({ amount: '1 1/2', unit: 'cup', ingredient: 'flour' }), '1 1/2 cups flour'],
    [sheet({ amount: '3-4', ingredient: 'carrots' }), '3-4 carrots'],
    [sheet({ amount: 'lots', ingredient: 'salt' }), null],
    [sheet({}), null],
  ])('%j', (values, text) => {
    expect(previewText(values)).toBe(text);
  });
});

describe('parseSheet', () => {
  it('gives the reading, the kind, and the text', () => {
    const parsed = parseSheet(
      sheet({ amount: '2', unit: 'can', ingredient: 'Chickpeas', buyAs: 'pantry' }),
    );
    expect(parsed).toMatchObject({
      ok: true,
      reading: { quantity: 2, quantityMax: null, unit: 'can', ingredient: 'chickpeas', note: null },
      buyAs: 'pantry',
      text: '2 tins chickpeas',
    });
  });

  it.each([
    [sheet({ amount: 'x', ingredient: 'a' }), 'amount'],
    [sheet({ amount: '4-3', ingredient: 'a' }), 'amount'],
    [sheet({ unit: 'bogus', ingredient: 'a' }), 'unit'],
    [sheet({}), 'ingredient'],
    [sheet({ ingredient: 'a', buyAs: 'nope' }), 'buyAs'],
  ])('refuses %j at %s', (values, field) => {
    const parsed = parseSheet(values);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(Object.keys(parsed.errors)).toContain(field);
  });
});

describe('sheetValues', () => {
  it('shows a range as one amount', () => {
    const values = sheetValues(
      { quantity: '3', quantityMax: '4', unit: 'clove', ingredient: 'garlic', note: '' },
      'whole',
    );
    expect(values).toEqual({
      amount: '3-4',
      unit: 'clove',
      ingredient: 'garlic',
      note: '',
      buyAs: 'whole',
    });
  });
});

describe('likelyMatches', () => {
  const catalog = [
    { name: 'chickpea', aliases: ['garbanzo bean'] },
    { name: 'tomato' },
    { name: 'tinned tomato', aliases: ['canned tomato'] },
    { name: 'flour' },
    { name: 'chickpea flour' },
  ];
  it.each([
    ['2 tins chickpeas drained', 'chickpeas', null, ['chickpea', 'chickpea flour']],
    ['400 g tinned tomatoes', 'tinned tomato', 'tomato', ['tomato', 'tinned tomato']],
    ['pinch of saffron', 'saffron', null, []],
  ])('%s', (text, wording, current, expected) => {
    expect(likelyMatches(text, wording, catalog, current)).toEqual(expected);
  });
  it('keeps at most the limit', () => {
    expect(likelyMatches('flour', null, catalog, null, 1)).toEqual(['flour']);
  });
});

describe('split', () => {
  it.each([
    ['salt and pepper', ['salt', 'pepper']],
    ['1 onion and 2 carrots', ['1 onion', '2 carrots']],
    ['olive oil', ['olive oil', '']],
  ])('guess %s', (text, parts) => {
    expect(guessSplit(text)).toEqual(parts);
  });

  const line = '0b2cc27a-0000-4000-8000-000000000001';
  it.each([
    [{ line, first: '1 onion', second: '2 carrots' }, true],
    [{ line, first: '1 onion', second: '  ' }, false],
    [{ line, first: 'a\nb', second: 'c' }, false],
    [{ line: 'x', first: 'a', second: 'b' }, false],
  ])('parseSplit %j', (input, ok) => {
    expect(parseSplit(input) !== null).toBe(ok);
  });
});
