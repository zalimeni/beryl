import { describe, expect, it } from 'vitest';
import {
  catalogIdOf,
  parseRemoveLine,
  parseRestore,
  parseSetKind,
  removeConfirmText,
} from './review-fix';

const ID = '3f2b8c1e-5d4a-4e7b-9a60-1c2d3e4f5a6b';

describe('parseSetKind', () => {
  it.each([
    [{ canonicalIngredientId: ID, kind: 'pantry' }, true],
    [{ canonicalIngredientId: ID, kind: 'measured' }, true],
    [{ canonicalIngredientId: ID.toUpperCase(), kind: 'whole' }, true],
    [{ canonicalIngredientId: ID, kind: 'bulk' }, false],
    [{ canonicalIngredientId: 'onion', kind: 'whole' }, false],
    [{ kind: 'whole' }, false],
    [null, false],
    [[], false],
  ])('%j gives ok=%s', (raw, ok) => {
    expect(parseSetKind(raw).ok).toBe(ok);
  });
});

describe('parseRemoveLine', () => {
  it.each([
    [{ recipeId: ID, position: 0, originalText: '1 tsp cumin' }, true],
    [{ recipeId: ID, position: 3, originalText: 'x' }, true],
    [{ recipeId: ID, position: -1, originalText: 'x' }, false],
    [{ recipeId: ID, position: 1.5, originalText: 'x' }, false],
    [{ recipeId: ID, position: 1, originalText: '' }, false],
    [{ recipeId: 'nope', position: 1, originalText: 'x' }, false],
    [{ recipeId: ID, position: '1', originalText: 'x' }, false],
  ])('%j gives ok=%s', (raw, ok) => {
    expect(parseRemoveLine(raw).ok).toBe(ok);
  });
});

describe('parseRestore', () => {
  it.each([
    [{ recipeId: ID, text: 'Ingredients:\n1 tsp cumin' }, true],
    [{ recipeId: ID, text: '' }, true],
    [{ recipeId: ID, text: 'x'.repeat(20001) }, false],
    [{ recipeId: ID }, false],
    [{ recipeId: 'x', text: 'a' }, false],
  ])('%j gives ok=%s', (raw, ok) => {
    expect(parseRestore(raw).ok).toBe(ok);
  });
});

describe('catalogIdOf', () => {
  it.each([
    ['c:abc', 'abc'],
    ['t:lemons', null],
    ['', null],
  ])('%s gives %s', (key, id) => {
    expect(catalogIdOf(key)).toBe(id);
  });
});

it('names the line and the recipe in the confirm', () => {
  expect(removeConfirmText('1 tsp cumin', 'Chilli')).toBe(
    'Remove "1 tsp cumin" from Chilli? This changes the recipe.',
  );
});
