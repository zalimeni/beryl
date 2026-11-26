import { describe, expect, it } from 'vitest';
import { isRunId, uniqueIds } from './ids';

const A = '90000000-0000-4000-8000-000000000001';
const B = '90000000-0000-4000-8000-000000000002';

describe('isRunId', () => {
  it.each([
    [A, true],
    ['not-an-id', false],
    ['', false],
    [null, false],
    [42, false],
    [`${A}0`, false],
  ])('%j', (value, expected) => {
    expect(isRunId(value)).toBe(expected);
  });
});

describe('uniqueIds', () => {
  it('drops repeats and anything that is not an id', () => {
    expect(uniqueIds([A, B, A, 'x', null, 3])).toEqual([A, B]);
  });
});
