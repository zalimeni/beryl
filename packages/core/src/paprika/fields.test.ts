import { describe, expect, it } from 'vitest';
import * as fixtures from './fixtures';
import {
  PAPRIKA_FIELD_MAX,
  PAPRIKA_FIELD_NAMES,
  pickCategories,
  pickPaprikaFields,
} from './fields';
import { PAPRIKA_LIMITS } from './limits';

describe('pickPaprikaFields', () => {
  it('keeps only the twelve fields this import reads', () => {
    const picked = pickPaprikaFields(fixtures.full);
    expect(picked).not.toBeNull();
    expect(Object.keys(picked!).sort()).toEqual([...PAPRIKA_FIELD_NAMES, 'categories'].sort());
    expect(PAPRIKA_FIELD_NAMES).toHaveLength(11);
    expect(picked!.categories).toEqual(['Soup', 'Weeknight']);
  });

  it('drops every photo field', () => {
    const picked = pickPaprikaFields(fixtures.full)!;
    const text = JSON.stringify(picked);
    expect(text).not.toContain('QUJDREVG');
    for (const name of ['photo', 'photo_data', 'photo_large', 'photo_hash', 'image_url']) {
      expect(picked).not.toHaveProperty(name);
    }
  });

  it('reads text and numbers, and makes everything else null', () => {
    const picked = pickPaprikaFields(fixtures.wrongTypes)!;
    expect(picked.name).toBe('Wrong Types');
    expect(picked.ingredients).toBeNull();
    expect(picked.directions).toBeNull();
    expect(picked.notes).toBe(42);
    expect(picked.description).toBeNull();
    expect(picked.servings).toBeNull();
    expect(picked.total_time).toBeNull();
    expect(picked.source_url).toBeNull();
  });

  it('turns a number that is not finite into null', () => {
    expect(pickPaprikaFields({ name: 'A', servings: Number.NaN })?.servings).toBeNull();
    expect(
      pickPaprikaFields({ name: 'A', servings: Number.POSITIVE_INFINITY })?.servings,
    ).toBeNull();
  });

  it('cuts long text to the limit for its field', () => {
    const picked = pickPaprikaFields({
      name: 'n'.repeat(10_000),
      ingredients: 'i'.repeat(1_000_000),
      notes: 'x'.repeat(1_000_000),
    })!;
    expect(picked.name).toHaveLength(PAPRIKA_FIELD_MAX.name);
    expect(picked.ingredients).toHaveLength(PAPRIKA_FIELD_MAX.ingredients);
    expect(picked.notes).toHaveLength(PAPRIKA_FIELD_MAX.notes);
  });

  it('does not split a surrogate pair when it cuts', () => {
    const name = `${'a'.repeat(PAPRIKA_FIELD_MAX.name - 1)}\u{1f372}`;
    const cut = pickPaprikaFields({ name })!.name as string;
    expect(cut).toHaveLength(PAPRIKA_FIELD_MAX.name - 1);
  });

  it('reads only own properties', () => {
    const inherited = Object.create({ name: 'Inherited', ingredients: '1 poison' }) as object;
    const picked = pickPaprikaFields(inherited)!;
    expect(picked.name).toBeNull();
    expect(picked.ingredients).toBeNull();
  });

  it('gives a prototype key no effect', () => {
    const picked = pickPaprikaFields(fixtures.prototypeKeys)!;
    expect(picked.name).toBe('Prototype Soup');
    expect(picked.ingredients).toBe('1 cup water');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.getPrototypeOf(picked)).toBe(Object.prototype);
  });

  it.each(fixtures.notObjects.map((value) => [value]))('returns null for %j', (value) => {
    expect(pickPaprikaFields(value)).toBeNull();
  });
});

describe('pickCategories', () => {
  it.each<[string, unknown, string[] | null]>([
    ['a list of text', ['Soup', 'Weeknight'], ['Soup', 'Weeknight']],
    ['an empty list', [], []],
    ['text, not a list', 'Soup', null],
    ['an object', { 0: 'Soup' }, null],
    ['null', null, null],
    ['entries that are not text', ['Soup', 1, null, ['x'], { a: 1 }], ['Soup']],
  ])('reads %s', (_name, value, expected) => {
    expect(pickCategories(value)).toEqual(expected);
  });

  it('keeps at most the raw limit, each cut to its length', () => {
    const many = Array.from({ length: PAPRIKA_LIMITS.rawCategories + 10 }, () =>
      'c'.repeat(PAPRIKA_LIMITS.rawCategory + 50),
    );
    const picked = pickCategories(many)!;
    expect(picked).toHaveLength(PAPRIKA_LIMITS.rawCategories);
    expect(picked.every((item) => item.length === PAPRIKA_LIMITS.rawCategory)).toBe(true);
  });

  it('is null when the recipe has no categories key', () => {
    expect(pickPaprikaFields({ name: 'A' })!.categories).toBeNull();
  });
});
