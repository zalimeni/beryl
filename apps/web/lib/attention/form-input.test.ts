import { describe, expect, it } from 'vitest';
import { INGREDIENT_NAME_MAX, normalizeIngredientName, parseForm } from './form-input';

const ID = '50000000-0000-4000-8000-000000000001';

describe('normalizeIngredientName', () => {
  it.each([
    ['Tomato', 'tomato'],
    ['  green   ONION ', 'green onion'],
    ['', ''],
  ])('%j becomes %j', (raw, expected) => {
    expect(normalizeIngredientName(raw)).toBe(expected);
  });
});

describe('parseForm lineId', () => {
  it('accepts a uuid', () => {
    expect(parseForm('lineId', { line: ID })).toEqual({ ok: true, data: { line: ID } });
  });

  it.each([[{}], [{ line: '' }], [{ line: 'abc' }], [{ line: 5 }]])('refuses %j', (input) => {
    expect(parseForm('lineId', input)).toMatchObject({ ok: false });
  });
});

describe('parseForm match', () => {
  it('normalizes the name and reads the checkbox', () => {
    expect(parseForm('match', { line: ID, ingredient: ' Tomato ', remember: 'on' })).toEqual({
      ok: true,
      data: { line: ID, ingredient: 'tomato', remember: true },
    });
  });

  it('reads a missing checkbox as off', () => {
    expect(parseForm('match', { line: ID, ingredient: 'tomato' })).toMatchObject({
      ok: true,
      data: { remember: false },
    });
  });

  it('works with FormData', () => {
    const form = new FormData();
    form.set('line', ID);
    form.set('ingredient', 'Onion');
    form.set('remember', 'on');
    expect(parseForm('match', form)).toMatchObject({
      ok: true,
      data: { ingredient: 'onion', remember: true },
    });
  });

  it.each([
    ['a blank name', { line: ID, ingredient: '   ' }, 'Type an ingredient name.'],
    [
      'a name that is too long',
      { line: ID, ingredient: 'x'.repeat(INGREDIENT_NAME_MAX + 1) },
      `Use at most ${INGREDIENT_NAME_MAX} characters.`,
    ],
    [
      'a control character',
      { line: ID, ingredient: 'to\u0000mato' },
      'Use letters and numbers only.',
    ],
  ])('refuses %s with a plain message', (_name, input, message) => {
    expect(parseForm('match', input)).toEqual({ ok: false, message });
  });

  it('gives a generic message for a bad id, without echoing it', () => {
    const result = parseForm('match', { line: 'bad-id-value', ingredient: 'tomato' });
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain('bad-id-value');
  });
});

describe('parseForm create', () => {
  const valid = { line: ID, name: 'Tomato', foodGroup: 'vegetable', shelfLife: 'perishable' };

  it('accepts a full form', () => {
    expect(parseForm('create', { ...valid, remember: 'on' })).toEqual({
      ok: true,
      data: {
        line: ID,
        name: 'tomato',
        foodGroup: 'vegetable',
        shelfLife: 'perishable',
        remember: true,
      },
    });
  });

  it.each([
    ['an unknown food group', { ...valid, foodGroup: 'nope' }],
    ['an unknown shelf life', { ...valid, shelfLife: 'forever' }],
    ['a missing food group', { line: ID, name: 'tomato', shelfLife: 'staple' }],
    ['a blank name', { ...valid, name: ' ' }],
  ])('refuses %s', (_name, input) => {
    expect(parseForm('create', input)).toMatchObject({ ok: false });
  });
});

describe('parseForm item', () => {
  it('accepts a uuid and refuses anything else', () => {
    expect(parseForm('item', { id: ID })).toEqual({ ok: true, data: { id: ID } });
    expect(parseForm('item', { id: 'x' })).toMatchObject({ ok: false });
  });
});
