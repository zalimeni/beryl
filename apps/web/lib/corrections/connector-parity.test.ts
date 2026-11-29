// The connector's `fix_lines` checks (packages/core/src/connector/fix.ts)
// must give the Fix line sheet's reading and line text. This compares the two
// on the same inputs, so a change to one fails here until the other follows.

import { parseFix } from '@beryl/core';
import { buildFixPayload } from '@beryl/core';
import { describe, expect, it } from 'vitest';
import { buildCorrectionContext } from './context';
import { parseSheet, readingText, type SheetValues } from './line-sheet';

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
