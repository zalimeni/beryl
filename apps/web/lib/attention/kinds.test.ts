import { describe, expect, it } from 'vitest';
import { ATTENTION_KINDS, isAttentionKind, kindLabel, KIND_LABELS } from './kinds';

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

  it('falls back to a calm label for an unknown kind', () => {
    expect(kindLabel('something_new')).toBe(KIND_LABELS.other);
  });
});
