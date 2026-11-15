import { describe, expect, it } from 'vitest';
import { LIMITS, limitList, truncateText } from './limits';

describe('truncateText', () => {
  it('leaves short text alone', () => {
    expect(truncateText('abc', 3)).toEqual({ text: 'abc', cut: false });
  });

  it('cuts long text and trims the end', () => {
    expect(truncateText('abcd efgh', 5)).toEqual({ text: 'abcd', cut: true });
  });

  it('does not split a surrogate pair', () => {
    const emoji = String.fromCodePoint(0x1f372);
    const result = truncateText(`ab${emoji}`, 3);
    expect(result).toEqual({ text: 'ab', cut: true });
  });
});

describe('limitList', () => {
  it('skips empty entries and reports nothing when within limits', () => {
    expect(limitList(['a', '', 'b'], 5, 5)).toEqual({
      items: ['a', 'b'],
      dropped: false,
      shortened: false,
    });
  });

  it('drops entries past the count and cuts long entries', () => {
    const result = limitList(['aaaaaa', 'b', 'c'], 2, 3);
    expect(result).toEqual({ items: ['aaa', 'b'], dropped: true, shortened: true });
  });

  it('does not report a drop for trailing empty entries', () => {
    expect(limitList(['a', '', ''], 1, 5).dropped).toBe(false);
  });

  it('stops reading a long list early', () => {
    let read = 0;
    function* many(): Generator<string> {
      for (let index = 0; index < 1_000_000; index += 1) {
        read += 1;
        yield 'x';
      }
    }
    limitList(many(), 3, 5);
    expect(read).toBe(4);
  });
});

describe('LIMITS', () => {
  it('matches the editor and the brief', () => {
    expect(LIMITS).toMatchObject({
      title: 200,
      sourceName: 200,
      ingredientLine: 300,
      ingredientLines: 100,
      step: 2000,
      steps: 100,
      jsonLdChars: 500_000,
      jsonLdBlocks: 20,
    });
  });
});
