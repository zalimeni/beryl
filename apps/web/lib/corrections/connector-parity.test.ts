// The connector's `fix_lines` checks (packages/core/src/connector/fix.ts)
// must give the Fix line sheet's reading and line text. This compares the two
// on the same inputs, so a change to one fails here until the other follows.

import {
  buildFixPayload,
  EDIT_LIMITS,
  FOOD_GROUP_VALUES,
  parseFix,
  parseNewIngredients,
  parseSplits,
  readSplitParts,
  SHELF_LIFE_VALUES,
} from '@beryl/core';
import { describe, expect, it } from 'vitest';
import { FOOD_GROUPS, SHELF_LIFE_CLASSES } from '../attention/ingredient-options';
import { INGREDIENT_NAME_MAX, parseForm } from '../attention/form-input';
import { buildIndex, buildIngredientRows } from '../recipes/build-rows';
import { buildCorrectionContext } from './context';
import { parseSheet, parseSplit, readingText, type SheetValues } from './line-sheet';

const ID = 'aaaaaaaa-0000-4000-8000-000000000001';

const cases: [string, Omit<SheetValues, 'buyAs'>][] = [
  [
    'an amount, unit, and note',
    { amount: '2', unit: 'can', ingredient: 'chickpeas', note: 'drained' },
  ],
  ['a fraction', { amount: '1 1/2', unit: 'cup', ingredient: 'flour', note: '' }],
  ['a range', { amount: '3-4', unit: '', ingredient: 'carrots', note: 'peeled' }],
  ['a range with to', { amount: '3 to 4', unit: 'clove', ingredient: 'garlic', note: '' }],
  ['equal ends', { amount: '2-2', unit: '', ingredient: 'eggs', note: '' }],
  ['a note only', { amount: '', unit: '', ingredient: '', note: 'to taste' }],
  ['a spaced name', { amount: '1', unit: '', ingredient: '  Spring   Onion ', note: '' }],
  ['a decimal comma', { amount: '0,5', unit: 'l', ingredient: 'milk', note: '' }],
];

describe('connector fix_lines and the Fix line sheet', () => {
  it.each(cases)('read %s the same way', (_name, values) => {
    const sheet = parseSheet({ ...values, buyAs: '' });
    expect(sheet.ok).toBe(true);
    if (!sheet.ok) return;
    const fix = parseFix({
      line_id: ID,
      amount: values.amount,
      unit: values.unit,
      ingredient: values.ingredient,
      note: values.note,
    });
    expect(fix).toMatchObject({
      quantity: sheet.reading.quantity,
      quantityMax: sheet.reading.quantityMax,
      unit: sheet.reading.unit,
      note: sheet.reading.note,
      ingredientName: sheet.reading.ingredient === '' ? null : sheet.reading.ingredient,
    });
    const stored = { original_text: '2 tins chickpeas or beans', canonical_ingredient_id: null };
    const payload = buildFixPayload(stored, fix, fix.ingredientName ?? '', null);
    expect(payload.original_text).toBe(sheet.text);
    expect(payload.original_text).toBe(readingText(sheet.reading));
  });

  it.each([
    ['lots', 'amount'],
    ['0', 'amount'],
    ['4-3', 'amount'],
    ['1000000', 'amount'],
  ])('both refuse the amount %j', (amount) => {
    expect(parseSheet({ amount, unit: '', ingredient: 'salt', note: '', buyAs: '' }).ok).toBe(
      false,
    );
    expect(() => parseFix({ line_id: ID, amount, ingredient: 'salt' })).toThrow();
  });

  it('both refuse a unit outside the list and an empty line', () => {
    expect(
      parseSheet({ amount: '1', unit: 'bucket', ingredient: 'salt', note: '', buyAs: '' }).ok,
    ).toBe(false);
    expect(() =>
      parseFix({ line_id: ID, amount: '1', unit: 'bucket', ingredient: 'salt' }),
    ).toThrow();
    const empty = parseFix({ line_id: ID, ingredient: '' });
    expect(() =>
      buildFixPayload({ original_text: 'x', canonical_ingredient_id: null }, empty, '', null),
    ).toThrow();
    expect(parseSheet({ amount: '', unit: '', ingredient: '', note: '', buyAs: '' }).ok).toBe(
      false,
    );
  });

  it.each([
    ['2 tins chickpeas or beans', false, null],
    ['1 leek or two', true, 'cccccccc-0000-4000-8000-000000000001'],
    ['some mace', true, null],
  ])('records the same first reading for %j', (original_text, needs_review, canonical) => {
    const line = { original_text, needs_review, canonical_ingredient_id: canonical };
    const web = buildCorrectionContext(line);
    const fix = parseFix({ line_id: ID, ingredient: 'salt' });
    const payload = buildFixPayload(line, fix, 'salt', null);
    expect(payload.correction.parsed).toEqual(web.parsed);
    expect(payload.correction.parser_version).toBe(web.parser_version);
    // The connector only fixes flagged lines, so it always records the flag reasons.
    if (needs_review) expect(payload.correction.flag_reasons).toEqual(web.flag_reasons);
  });
});

// The connector's `split_lines` and `create_ingredients` against the app's
// `splitSheetAction` and `createIngredientAction` (same limits, same reading).

describe('connector split_lines and the split sheet', () => {
  const catalog = [
    { id: 'bbbbbbbb-0000-4000-8000-000000000001', name: 'salt', aliases: ['sea salt'] },
    { id: 'bbbbbbbb-0000-4000-8000-000000000002', name: 'thyme', aliases: [] },
  ];

  it.each([
    ['salt', 'black pepper'],
    ['1 tsp thyme', '1 tsp parsley'],
    ['  2 cups sea salt  ', '3-4 carrots, peeled'],
  ])('read %j and %j as the editor does', (first, second) => {
    const sheet = parseSplit({ line: ID, first, second });
    expect(sheet).not.toBeNull();
    const rows = readSplitParts([first.trim(), second.trim()], 'sauce', {
      catalog,
      sectionNames: ['sauce'],
    });
    const index = buildIndex(catalog);
    const app = [sheet!.first, sheet!.second].map(
      (text) => buildIngredientRows(text, index)[0] ?? null,
    );
    rows.forEach((row, i) => {
      const expected = app[i];
      expect(expected).not.toBeNull();
      const { position: _position, section: _section, ...rest } = expected!;
      expect(row).toEqual(rest);
    });
  });

  it.each([
    ['a blank part', 'a', '   '],
    ['a part over 300', 'a', 'x'.repeat(301)],
    ['a newline', 'a', 'b\nc'],
  ])('both refuse %s', (_name, first, second) => {
    expect(parseSplit({ line: ID, first, second })).toBeNull();
    expect(() => parseSplits({ splits: [{ line_id: ID, parts: [first, second] }] })).toThrow();
  });

  it('both take a part of 300 characters', () => {
    const text = 'x'.repeat(300);
    expect(parseSplit({ line: ID, first: text, second: 'b' })).not.toBeNull();
    expect(parseSplits({ splits: [{ line_id: ID, parts: [text, 'b'] }] })).toHaveLength(1);
  });
});

describe('connector create_ingredients and the New ingredient form', () => {
  it('lists the same food groups and shelf lives as the form', () => {
    expect([...FOOD_GROUP_VALUES]).toEqual([...FOOD_GROUPS]);
    expect([...SHELF_LIFE_VALUES]).toEqual([...SHELF_LIFE_CLASSES]);
    expect(EDIT_LIMITS.nameChars).toBe(INGREDIENT_NAME_MAX);
  });

  it.each(['  Spring   Onion ', 'tomato', 'Crème Fraîche'])('normalise %j the same way', (name) => {
    const form = parseForm('create', {
      line: ID,
      name,
      foodGroup: 'other',
      shelfLife: 'long_life',
    });
    expect(form.ok).toBe(true);
    if (!form.ok) return;
    expect(parseNewIngredients({ ingredients: [{ name }] })[0]?.name).toBe(form.data.name);
  });

  it.each([['   '], ['x'.repeat(101)], ['a\u0007b']])('both refuse the name %j', (name) => {
    expect(
      parseForm('create', { line: ID, name, foodGroup: 'other', shelfLife: 'long_life' }).ok,
    ).toBe(false);
    expect(() => parseNewIngredients({ ingredients: [{ name }] })).toThrow();
  });

  it('both take a name of 100 characters', () => {
    const name = 'x'.repeat(100);
    expect(
      parseForm('create', { line: ID, name, foodGroup: 'other', shelfLife: 'long_life' }).ok,
    ).toBe(true);
    expect(parseNewIngredients({ ingredients: [{ name }] })).toHaveLength(1);
  });
});
