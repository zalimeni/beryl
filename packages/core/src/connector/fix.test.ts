import { describe, expect, it } from 'vitest';
import { buildFixContext, buildFixPayload, parseAmountText, parseFix, parseFixes } from './fix';

const ID = 'aaaaaaaa-0000-4000-8000-000000000001';
const ING = 'bbbbbbbb-0000-4000-8000-000000000001';

describe('parseAmountText', () => {
  it.each([
    ['', null, null],
    ['2', 2, null],
    ['1 1/2', 1.5, null],
    ['1/2', 0.5, null],
    ['0,5', 0.5, null],
    ['3-4', 3, 4],
    ['3 to 4', 3, 4],
    ['2-2', 2, null],
  ])('%j', (text, quantity, quantityMax) => {
    expect(parseAmountText(text)).toEqual({ quantity, quantityMax });
  });

  it.each(['lots', '0', '-1', '4-3', '1/0', '1000000', '2 cups'])('refuses %j', (text) => {
    expect(() => parseAmountText(text)).toThrow();
  });
});

describe('parseFix', () => {
  const ok = {
    line_id: ID,
    amount: '2',
    unit: 'can',
    ingredient: ' Chick  Peas ',
    note: ' drained ',
  };

  it('normalises a fix', () => {
    expect(parseFix(ok)).toEqual({
      lineId: ID,
      quantity: 2,
      quantityMax: null,
      unit: 'can',
      note: 'drained',
      ingredientId: null,
      ingredientName: 'chick peas',
    });
  });

  it('reads an empty ingredient as none, and an id as an id', () => {
    expect(parseFix({ line_id: ID, ingredient: '' }).ingredientName).toBeNull();
    expect(parseFix({ line_id: ID, ingredient_id: ING }).ingredientId).toBe(ING);
  });

  it.each([
    ['not an object', 'x'],
    ['an unknown field', { ...ok, buy_as: 'x' }],
    ['a bad line id', { ...ok, line_id: '../x' }],
    ['no ingredient field', { line_id: ID, amount: '2' }],
    ['both ingredient fields', { ...ok, ingredient_id: ING }],
    ['a bad ingredient id', { line_id: ID, ingredient_id: 'nope' }],
    ['an unknown unit', { ...ok, unit: 'handful of' }],
    ['a long note', { ...ok, note: 'x'.repeat(301) }],
    ['a long ingredient', { ...ok, ingredient: 'x'.repeat(101) }],
    ['a control character', { ...ok, ingredient: 'a\u0000b' }],
    ['a number for text', { ...ok, note: 5 }],
  ])('refuses %s', (_name, fix) => {
    expect(() => parseFix(fix)).toThrow();
  });
});

describe('parseFixes', () => {
  const fix = (id: string) => ({ line_id: id, ingredient: 'salt' });
  const many = (n: number) =>
    Array.from({ length: n }, (_, i) => fix(ID.replace(/1$/, '') + String(i).padStart(1, '0')));

  it('refuses none, more than 50, repeats, and other arguments', () => {
    expect(() => parseFixes({})).toThrow(/list/);
    expect(() => parseFixes({ fixes: [] })).toThrow(/list/);
    expect(() => parseFixes({ fixes: [fix(ID), fix(ID)] })).toThrow(/once/);
    expect(() => parseFixes({ fixes: [fix(ID)], extra: 1 })).toThrow(/unknown argument/);
    const fifty1 = Array.from({ length: 51 }, (_, i) =>
      fix(`aaaaaaaa-0000-4000-8000-${String(i).padStart(12, '0')}`),
    );
    expect(() => parseFixes({ fixes: fifty1 })).toThrow(/at most 50/);
    expect(parseFixes({ fixes: fifty1.slice(0, 50) })).toHaveLength(50);
    expect(many(1)).toHaveLength(1);
  });
});

describe('buildFixPayload', () => {
  const stored = { original_text: '2 tins chickpeas or beans', canonical_ingredient_id: null };

  it('rebuilds the line text, reads the item back, and records the first reading', () => {
    const fix = parseFix({
      line_id: ID,
      amount: '2',
      unit: 'can',
      ingredient: 'chickpeas',
      note: 'drained',
    });
    const payload = buildFixPayload(stored, fix, 'chickpeas', ING);
    expect(payload.original_text).toBe('2 tins chickpeas, drained');
    expect(payload.item).toBe('chickpea');
    expect(payload.reading).toEqual({
      quantity: 2,
      quantity_max: null,
      unit: 'can',
      note: 'drained',
      canonical_ingredient_id: ING,
    });
    expect(payload.correction.flag_reasons).toContain('unmatched-item');
    expect(payload.correction.parsed.item).toBe(buildFixContext(stored).parsed.item);
  });

  it('refuses a fix that leaves nothing', () => {
    const fix = parseFix({ line_id: ID, ingredient: '' });
    expect(() => buildFixPayload(stored, fix, '', null)).toThrow(/needs an ingredient/);
  });
});

describe('hidden characters in a note', () => {
  it('are dropped', () => {
    const fix = parseFix({ line_id: ID, ingredient: 'salt', note: 'to​ taste‮' });
    expect(fix.note).toBe('to taste');
  });
});

describe('whitespace in a note', () => {
  it('collapses to single spaces, so the line text has none doubled', () => {
    const fix = parseFix({ line_id: ID, ingredient: 'salt', note: ' to\n\n  taste\t ' });
    expect(fix.note).toBe('to taste');
  });
});
