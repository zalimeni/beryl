import { describe, expect, it } from 'vitest';
import { UNIT_TABLE } from '@beryl/core';
import {
  FIX_LIMITS,
  NO_UNIT,
  numberToText,
  parseAmount,
  parseFixForm,
  parseLineId,
  readFixValues,
  toReadingJson,
  UNIT_KEYS,
  valuesForLine,
  type FixFormValues,
} from './fix-reading';

const base: FixFormValues = { quantity: '', quantityMax: '', unit: '', ingredient: '', note: '' };
const form = (values: Partial<FixFormValues>) => ({ ...base, ...values });

describe('parseAmount', () => {
  it.each([
    ['2', 2],
    ['1.5', 1.5],
    ['1,5', 1.5],
    ['0.25', 0.25],
    ['1/2', 0.5],
    ['1 1/2', 1.5],
    ['1/3', 0.3333],
    [' 3 ', 3],
    ['0', 0],
  ])('reads %j as %s', (text, value) => {
    expect(parseAmount(text)).toBe(value);
  });

  it.each(['', 'abc', '-1', '1/0', '1 1/0', '1.23456', '1e3', '1/2/3', '1..5', '2 cups'])(
    'rejects %j',
    (text) => {
      expect(parseAmount(text)).toBeNull();
    },
  );
});

describe('numberToText', () => {
  it.each([
    [null, ''],
    [2, '2'],
    [1.5, '1.5'],
    [0.3333, '0.3333'],
    [2.0, '2'],
  ])('shows %s as %j', (value, text) => {
    expect(numberToText(value)).toBe(text);
  });
});

describe('valuesForLine', () => {
  it('shows the stored values as text', () => {
    expect(
      valuesForLine({
        quantity: 2,
        quantity_max: 3,
        unit: 'cup',
        note: 'diced',
        canonical_name: 'onion',
      }),
    ).toEqual({ quantity: '2', quantityMax: '3', unit: 'cup', ingredient: 'onion', note: 'diced' });
  });

  it('shows empty text for nothing', () => {
    expect(
      valuesForLine({
        quantity: null,
        quantity_max: null,
        unit: null,
        note: null,
        canonical_name: null,
      }),
    ).toEqual(base);
  });

  it('shows an unknown unit as none', () => {
    expect(
      valuesForLine({
        quantity: 1,
        quantity_max: null,
        unit: 'zork',
        note: null,
        canonical_name: null,
      }).unit,
    ).toBe(NO_UNIT);
  });
});

describe('UNIT_KEYS', () => {
  it('is the keys of the core unit table, in order, without duplicates', () => {
    expect(UNIT_KEYS).toEqual(UNIT_TABLE.map((unit) => unit.key));
    expect(new Set(UNIT_KEYS).size).toBe(UNIT_KEYS.length);
  });
});

describe('readFixValues', () => {
  it('reads text and treats anything else as empty', () => {
    const data = new FormData();
    data.set('quantity', '2');
    data.set('note', new Blob(['x']), 'n.txt');
    expect(readFixValues(data)).toEqual({ ...base, quantity: '2' });
  });

  it('makes line endings uniform', () => {
    expect(readFixValues({ note: 'a\r\nb' }).note).toBe('a\nb');
  });
});

describe('parseFixForm', () => {
  it('accepts an empty form: everything cleared', () => {
    expect(parseFixForm(base)).toEqual({
      ok: true,
      data: { quantity: null, quantityMax: null, unit: null, ingredient: '', note: null },
    });
  });

  it('cleans and converts a full form', () => {
    expect(
      parseFixForm(
        form({
          quantity: '1 1/2',
          quantityMax: '2',
          unit: 'cup',
          ingredient: '  Green   Onion ',
          note: ' finely chopped ',
        }),
      ),
    ).toEqual({
      ok: true,
      data: {
        quantity: 1.5,
        quantityMax: 2,
        unit: 'cup',
        ingredient: 'green onion',
        note: 'finely chopped',
      },
    });
  });

  it('reads equal ends as one amount', () => {
    const result = parseFixForm(form({ quantity: '2', quantityMax: '2' }));
    expect(result.ok && result.data).toMatchObject({ quantity: 2, quantityMax: null });
  });

  it.each([
    ['quantity', { quantity: 'two' }, 'The amount must be a number, such as 2 or 1/2.'],
    ['quantity', { quantity: '0' }, 'The amount must be more than zero.'],
    ['quantity', { quantity: '100001' }, 'The amount is too large.'],
    [
      'quantityMax',
      { quantity: '2', quantityMax: 'x' },
      'The upper amount must be a number, such as 2 or 1/2.',
    ],
    [
      'quantityMax',
      { quantity: '3', quantityMax: '2' },
      'The upper amount must not be below the lower amount.',
    ],
    ['quantityMax', { quantityMax: '2' }, 'Add the lower amount too, or clear the upper amount.'],
    ['unit', { unit: 'zork' }, 'Choose a unit from the list.'],
    ['unit', { unit: 'Cup' }, 'Choose a unit from the list.'],
    [
      'ingredient',
      { ingredient: 'x'.repeat(FIX_LIMITS.ingredient + 1) },
      'Use at most 100 characters.',
    ],
    [
      'note',
      { note: 'x'.repeat(FIX_LIMITS.note + 1) },
      'The note must be 300 characters or fewer.',
    ],
  ])('reports a friendly error for %s: %j', (field, change, message) => {
    expect(parseFixForm(form(change))).toEqual({ ok: false, errors: { [field]: message } });
  });

  it('reports every bad field at once', () => {
    const result = parseFixForm(form({ quantity: 'x', unit: 'nope', note: 'x'.repeat(301) }));
    expect(!result.ok && Object.keys(result.errors).sort()).toEqual(['note', 'quantity', 'unit']);
  });

  it('never echoes input in an error', () => {
    const marker = 'secret-marker@@';
    const result = parseFixForm(form({ quantity: marker, unit: marker }));
    expect(JSON.stringify(result)).not.toContain(marker);
  });

  it('accepts every unit in the core table', () => {
    for (const key of UNIT_KEYS) expect(parseFixForm(form({ unit: key })).ok).toBe(true);
  });
});

describe('toReadingJson', () => {
  it('sends every key with the database column names, so a cleared field is cleared', () => {
    expect(
      toReadingJson(
        { quantity: 2, quantityMax: null, unit: null, ingredient: '', note: null },
        'id-1',
      ),
    ).toEqual({
      quantity: 2,
      quantity_max: null,
      unit: null,
      note: null,
      canonical_ingredient_id: 'id-1',
    });
  });

  it('sends a null ingredient when there is none', () => {
    expect(
      toReadingJson(
        { quantity: null, quantityMax: null, unit: 'cup', ingredient: '', note: 'x' },
        null,
      ),
    ).toMatchObject({ canonical_ingredient_id: null, unit: 'cup', note: 'x' });
  });
});

describe('parseLineId', () => {
  it('accepts a uuid', () => {
    const id = '50000000-0000-4000-8000-000000000001';
    expect(parseLineId({ line: id })).toBe(id);
  });

  it.each([[undefined], [''], ['nope'], [3]])('rejects %j', (line) => {
    expect(parseLineId({ line })).toBeNull();
  });
});
