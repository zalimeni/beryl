import { describe, expect, it } from 'vitest';
import {
  ATTENTION_KINDS,
  isAttentionKind,
  itemLabel,
  kindLabel,
  KIND_LABELS,
  PREVIEW_ONLY_LABEL,
} from './kinds';

describe('attention kinds', () => {
  it('has a plain-word label for every kind', () => {
    for (const kind of ATTENTION_KINDS) expect(KIND_LABELS[kind]).toMatch(/\w/);
  });

  it.each([
    ['import_failed', true],
    ['other', true],
    ['nope', false],
    ['', false],
    [null, false],
    [3, false],
  ])('isAttentionKind(%j) is %s', (value, expected) => {
    expect(isAttentionKind(value)).toBe(expected);
  });

  it('labels an import_again item with the question it asks', () => {
    expect(kindLabel('import_again')).toBe('Imported again; replace?');
  });

  it('falls back to a calm label for an unknown kind', () => {
    expect(kindLabel('something_new')).toBe(KIND_LABELS.other);
  });

  it.each([
    ['recipe_incomplete', { reason: 'preview-only' }, PREVIEW_ONLY_LABEL],
    ['recipe_incomplete', { reason: 'preview-only', url: 'https://a.example' }, PREVIEW_ONLY_LABEL],
    ['recipe_incomplete', { reason: 'other' }, KIND_LABELS.recipe_incomplete],
    ['recipe_incomplete', {}, KIND_LABELS.recipe_incomplete],
    ['recipe_incomplete', null, KIND_LABELS.recipe_incomplete],
    ['recipe_incomplete', 'preview-only', KIND_LABELS.recipe_incomplete],
    ['recipe_incomplete', ['preview-only'], KIND_LABELS.recipe_incomplete],
    ['import_failed', { reason: 'preview-only' }, KIND_LABELS.import_failed],
    ['something_new', { reason: 'preview-only' }, KIND_LABELS.other],
  ])('itemLabel(%j, %j) is %j', (kind, detail, expected) => {
    expect(itemLabel(kind, detail)).toBe(expected);
  });
});
