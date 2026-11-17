import { describe, expect, expectTypeOf, it } from 'vitest';
import { nullableArg, toJson, type JsonCompatible } from './args';

describe('toJson', () => {
  it.each([
    ['an object', { a: 1, b: 'two', c: null }],
    ['an array', [1, 'two', true]],
    ['a nested value', { list: [{ x: 1 }], flag: false }],
  ])('returns %s unchanged', (_name, value) => {
    expect(toJson(value)).toBe(value);
  });

  it('accepts an interface made of JSON values', () => {
    interface Reading {
      quantity: number | null;
      unit: string | null;
      tags: readonly string[];
    }
    const reading: Reading = { quantity: 2, unit: 'cup', tags: ['a'] };
    expect(toJson(reading)).toEqual({ quantity: 2, unit: 'cup', tags: ['a'] });
  });

  it('marks non-JSON values as never', () => {
    expectTypeOf<JsonCompatible<() => void>>().toEqualTypeOf<never>();
    expectTypeOf<JsonCompatible<bigint>>().toEqualTypeOf<never>();
    expectTypeOf<JsonCompatible<{ a: string }>>().toEqualTypeOf<{ a: string }>();
  });
});

describe('nullableArg', () => {
  it.each([['text'], [null]])('passes %s through', (value) => {
    expect(nullableArg<string>(value)).toBe(value);
  });
});
