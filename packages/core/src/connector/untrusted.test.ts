import { describe, expect, it } from 'vitest';
import { capList, capText, cleanUntrusted, CUT_MARK } from './untrusted';

describe('cleanUntrusted', () => {
  it.each([
    [null, null],
    [undefined, null],
    ['   ', null],
    ['  Leek  and\tpotato ', 'Leek and potato'],
    ['line one\r\nline two', 'line one\nline two'],
    ['a\n\n\n\n\nb', 'a\n\nb'],
    ['hid\u200bden\u202eevil\u2066text\ufeff', 'hiddenevil' + 'text'],
    ['bell\u0007 and esc\u001b[31m', 'bell and esc[31m'],
    ['c1\u0085 control', 'c1 control'],
  ])('%j becomes %j', (input, expected) => {
    expect(cleanUntrusted(input, 100)).toBe(expected);
  });

  it.each([
    ['short', 10, 'short'],
    ['exactly ten', 11, 'exactly ten'],
    ['much longer than this', 10, `much long${CUT_MARK}`],
    ['🍲🍲🍲🍲', 3, `🍲🍲${CUT_MARK}`],
  ])('caps %j at %i characters', (input, max, expected) => {
    expect(cleanUntrusted(input, max)).toBe(expected);
    expect([...(cleanUntrusted(input, max) ?? '')].length).toBeLessThanOrEqual(max);
  });

  it('refuses a cap below one', () => {
    expect(() => capText('x', 0)).toThrow(RangeError);
  });
});

describe('capList', () => {
  it.each([
    [[1, 2, 3], 5, [1, 2, 3], 0],
    [[1, 2, 3], 2, [1, 2], 1],
    [[], 2, [], 0],
  ])('%j capped at %i', (items, max, kept, omitted) => {
    expect(capList(items, max)).toEqual({ items: kept, omitted });
  });
});
