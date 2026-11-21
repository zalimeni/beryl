import { describe, expect, it } from 'vitest';
import { INCOMPLETE_PREVIEW, isIncompleteImport } from './partial';

describe('isIncompleteImport', () => {
  it.each([
    [INCOMPLETE_PREVIEW, true],
    ['', false],
    ['on', false],
    [null, false],
  ])('%j is %s', (value, expected) => {
    expect(isIncompleteImport(value)).toBe(expected);
  });
});
