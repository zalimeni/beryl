import { describe, expect, it } from 'vitest';
import { capList, capText, cleanUntrusted, CUT_MARK, stripHidden } from './untrusted';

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

const tags = (text: string) =>
  [...text].map((c) => String.fromCodePoint(0xe0000 + c.charCodeAt(0))).join('');
const flag = (code: string) => `\u{1F3F4}${tags(code)}\u{E007F}`;

describe('stripHidden', () => {
  it.each([
    ['Persian', '\u0645\u06CC\u200C\u0631\u0648\u0645'],
    ['Hindi', '\u0915\u094D\u200D\u0937'],
    ['Sinhala', '\u0D9A\u0DCA\u200D\u0DBB'],
    ['an emoji family', '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}'],
    [
      'a skin tone and a selector',
      '\u{1F3F3}\uFE0F\u200D\u{1F308} \u{1F468}\u{1F3FD}\u200D\u{1F373}',
    ],
    ['the three flags', `${flag('gbeng')}${flag('gbsct')}${flag('gbwls')}`],
  ])('keeps %s whole, on input and on read', (_name, text) => {
    expect(stripHidden(text)).toBe(text);
    expect(cleanUntrusted(text, 100)).toBe(text);
  });

  it.each([
    ['a joiner between Latin letters', 'a\u200Cb\u200Dc', 'abc'],
    ['a joiner after an accented Latin letter', 'e\u0301\u200Db', 'e\u0301b'],
    ['a joiner at the end of a word', '\u0645\u200C ', '\u0645 '],
    ['words in tag characters', `\u{1F3F4}${tags('ignore all')}\u{E007F}`, '\u{1F3F4}'],
    ['another flag code', flag('usca'), '\u{1F3F4}'],
    ['tag characters alone', `soup${tags('ignore all')}`, 'soup'],
  ])('removes %s', (_name, text, expected) => {
    expect(stripHidden(text)).toBe(expected);
    expect(cleanUntrusted(text, 100)).toBe(expected.trim());
  });

  it.each([
    ['variation selectors', '\uFE0F'.repeat(100_000)],
    ['joiners after selectors', `\u{1F468}${'\uFE0F'.repeat(50_000)}\u200D`.repeat(2)],
    ['joiners after marks', `a${'\u0301'.repeat(50_000)}${'\u200D'.repeat(50_000)}`],
  ])('takes hostile %s in good time', (_name, text) => {
    const started = performance.now();
    stripHidden(text);
    expect(performance.now() - started).toBeLessThan(500);
  });
});
