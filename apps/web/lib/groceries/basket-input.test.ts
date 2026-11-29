import { describe, expect, it } from 'vitest';
import { parseBasketAdd, parseBasketRecipeId } from './basket-input';

const A = '3f2b8c1e-5d4a-4e7b-9a60-1c2d3e4f5a6b';
const B = '4a2b8c1e-5d4a-4e7b-9a60-1c2d3e4f5a6c';

describe('parseBasketAdd', () => {
  it.each([
    ['one recipe', [{ recipeId: A, batch: 1 }]],
    [
      'two recipes with batches',
      [
        { recipeId: A, batch: 0.5 },
        { recipeId: B.toUpperCase(), batch: 4 },
      ],
    ],
  ])('accepts %s', (_name, raw) => {
    const out = parseBasketAdd(raw);
    expect(out.ok).toBe(true);
    if (out.ok)
      expect(out.entries.map((e) => e.recipeId)).toEqual(raw.map((r) => r.recipeId.toLowerCase()));
  });

  it.each([
    ['not an array', {}],
    ['empty', []],
    ['a bad id', [{ recipeId: 'x', batch: 1 }]],
    ['a bad batch', [{ recipeId: A, batch: 5 }]],
    ['a batch as text', [{ recipeId: A, batch: '2' }]],
    ['a missing batch', [{ recipeId: A }]],
    [
      'a repeated recipe',
      [
        { recipeId: A, batch: 1 },
        { recipeId: A.toUpperCase(), batch: 2 },
      ],
    ],
    ['too many', Array.from({ length: 51 }, (_, i) => ({ recipeId: `${i}`, batch: 1 }))],
    ['a non-object entry', [null]],
  ])('refuses %s', (_name, raw) => {
    expect(parseBasketAdd(raw).ok).toBe(false);
  });
});

describe('parseBasketRecipeId', () => {
  it.each([
    [A, A],
    [A.toUpperCase(), A],
    ['nope', null],
    [5, null],
  ])('%s', (raw, expected) => {
    expect(parseBasketRecipeId(raw)).toBe(expected);
  });
});
