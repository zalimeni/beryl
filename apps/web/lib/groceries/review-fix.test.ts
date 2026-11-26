import { describe, expect, it } from 'vitest';
import {
  catalogIdOf,
  currentKindNote,
  lineKindResult,
  ownKindNote,
  parseLineKind,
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

describe('parseLineKind', () => {
  const line = { position: 2, originalText: '1 head garlic' };
  it.each([
    ['one line', { recipeId: ID, lines: [line], kind: 'pantry' }, true],
    ['two lines', { recipeId: ID, lines: [line, { ...line, position: 5 }], kind: 'whole' }, true],
    ['an upper-case id', { recipeId: ID.toUpperCase(), lines: [line], kind: 'measured' }, true],
    ['a null kind, which clears', { recipeId: ID, lines: [line], kind: null }, true],
    ['an unknown kind', { recipeId: ID, lines: [line], kind: 'jar' }, false],
    ['no kind', { recipeId: ID, lines: [line] }, false],
    ['no lines', { recipeId: ID, lines: [], kind: 'pantry' }, false],
    ['too many lines', { recipeId: ID, lines: Array(51).fill(line), kind: 'pantry' }, false],
    [
      'a negative position',
      { recipeId: ID, lines: [{ ...line, position: -1 }], kind: 'pantry' },
      false,
    ],
    ['empty text', { recipeId: ID, lines: [{ ...line, originalText: '' }], kind: 'pantry' }, false],
    ['a bad id', { recipeId: 'x', lines: [line], kind: 'pantry' }, false],
    ['lines that are not a list', { recipeId: ID, lines: line, kind: 'pantry' }, false],
    ['null', null, false],
  ])('%s gives ok=%s', (_name, raw, ok) => {
    expect(parseLineKind(raw).ok).toBe(ok);
  });

  it('lower-cases the recipe id', () => {
    const parsed = parseLineKind({ recipeId: ID.toUpperCase(), lines: [line], kind: 'pantry' });
    expect(parsed.ok && parsed.value.recipeId).toBe(ID);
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
    [
      { recipeId: ID, text: 'a', removed: { position: 0, originalText: 'a', buyAs: 'pantry' } },
      true,
    ],
    [{ recipeId: ID, text: 'a', removed: { position: 0, originalText: 'a', buyAs: null } }, true],
    [{ recipeId: ID, text: 'a', removed: { position: 0, originalText: 'a', buyAs: 'jar' } }, false],
    [{ recipeId: ID, text: 'a', removed: { position: -1, originalText: 'a', buyAs: null } }, false],
    [{ recipeId: ID, text: 'a', removed: { position: 0, originalText: '', buyAs: null } }, false],
    [{ recipeId: ID, text: 'a', removed: 'x' }, false],
  ])('%j gives ok=%s', (raw, ok) => {
    expect(parseRestore(raw).ok).toBe(ok);
  });

  it('carries the removed line', () => {
    const removed = { position: 1, originalText: 'garlic', buyAs: 'pantry' as const };
    const parsed = parseRestore({ recipeId: ID, text: 'a', removed });
    expect(parsed.ok && parsed.value.removed).toEqual(removed);
  });
});

describe('lineKindResult', () => {
  it.each([
    [2, 2, false, 'ok', 'Saved for this recipe.'],
    [1, 1, true, 'ok', 'Cleared for this recipe.'],
    [
      1,
      2,
      false,
      'ok',
      'Saved for 1 of 2 lines. The others had changed meanwhile. Reload the page and check them.',
    ],
    [
      1,
      3,
      true,
      'ok',
      'Cleared for 1 of 3 lines. The others had changed meanwhile. Reload the page and check them.',
    ],
    [0, 2, false, 'error', 'That line has changed or is gone. Reload the page and try again.'],
  ])('%i of %i (clear=%s) is %s', (changed, total, clear, status, message) => {
    expect(lineKindResult(changed, total, clear)).toEqual({ status, message });
  });
});

describe('currentKindNote and ownKindNote', () => {
  it.each([
    [null, 'Now: no kind yet.'],
    ['whole' as const, 'Now: Whole.'],
  ])('currentKindNote(%s)', (kind, note) => {
    expect(currentKindNote(kind)).toBe(note);
  });

  it.each([
    [[null, undefined], null],
    [['pantry', 'pantry'], 'Set for this recipe: Pantry.'],
    [['pantry'], 'Set for this recipe: Pantry.'],
    [['pantry', null], 'Some lines of this recipe have their own kind.'],
    [['pantry', 'whole'], 'Some lines of this recipe have their own kind.'],
  ] as const)('ownKindNote(%j)', (kinds, note) => {
    expect(ownKindNote(kinds)).toBe(note);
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
