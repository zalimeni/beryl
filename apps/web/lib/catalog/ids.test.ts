import { describe, expect, it } from 'vitest';
import { isEntryId, parseNotice } from './ids';

describe('isEntryId', () => {
  it.each([
    ['20000000-0000-4000-8000-000000000001', true],
    ['20000000-0000-4000-8000-00000000000G', false],
    ['', false],
    [null, false],
    [42, false],
    ["x'; drop table canonical_ingredients; --", false],
  ])('%j is %s', (value, expected) => {
    expect(isEntryId(value)).toBe(expected);
  });
});

describe('parseNotice', () => {
  it.each([
    ['deleted', 'deleted'],
    ['in-use', 'in-use'],
    ['gone', 'gone'],
    ['failed', 'failed'],
    ['other', null],
    [undefined, null],
  ])('%j is %j', (value, expected) => {
    expect(parseNotice(value)).toBe(expected);
  });
});
