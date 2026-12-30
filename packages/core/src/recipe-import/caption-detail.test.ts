import { describe, expect, it } from 'vitest';
import { CAPTION_DETAIL_MAX, captionForDetail } from './caption-detail';

describe('captionForDetail', () => {
  it.each([
    ['removes hidden and control characters', 'a\u0007b\u200bc\u202ed', 'abcd'],
    ['keeps lines and tabs, and trims', ' one\r\ntwo\tthree \n', 'one\ntwo\tthree'],
  ])('%s', (_name, input, expected) => {
    expect(captionForDetail(input)).toBe(expected);
  });

  it('cuts at the limit without splitting a pair', () => {
    const text = `${'a'.repeat(CAPTION_DETAIL_MAX - 1)}\u{1F600}tail`;
    expect(captionForDetail(text)).toBe('a'.repeat(CAPTION_DETAIL_MAX - 1));
  });
});
