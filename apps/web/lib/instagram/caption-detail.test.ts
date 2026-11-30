import { describe, expect, it } from 'vitest';
import { CAPTION_DETAIL_MAX, captionForDetail, splitCaption } from './caption-detail';

describe('captionForDetail', () => {
  it.each([
    ['trims and keeps line breaks', '  one\r\ntwo  ', 'one\ntwo'],
    [
      'keeps markup as text',
      '<script>x</script> [a](https://x.test)',
      '<script>x</script> [a](https://x.test)',
    ],
    ['drops control characters', 'a\u0000b\u0007c', 'abc'],
    ['drops zero-width and direction marks', 'a​b‮c⁦d', 'abcd'],
    ['drops tag characters', 'a\u{e0041}\u{e007f}b', 'ab'],
    ['drops noncharacters', 'a\ufffeb\uffffc', 'abc'],
    ['keeps tabs', 'a\tb', 'a\tb'],
  ])('%s', (_name, input, expected) => {
    expect(captionForDetail(input)).toBe(expected);
  });

  it('cuts at the limit without splitting a surrogate pair', () => {
    const text = `${'a'.repeat(CAPTION_DETAIL_MAX - 1)}😀tail`;
    const cut = captionForDetail(text);
    expect(cut.length).toBeLessThanOrEqual(CAPTION_DETAIL_MAX);
    expect(cut).toBe('a'.repeat(CAPTION_DETAIL_MAX - 1));
  });
});

describe('splitCaption', () => {
  it.each([
    ['a caption', { url: 'u', caption: 'text' }, 'text', { url: 'u' }],
    ['a blank caption', { caption: '  ' }, null, { caption: '  ' }],
    ['a caption that is not a string', { caption: 5 }, null, { caption: 5 }],
    ['no caption', { url: 'u' }, null, { url: 'u' }],
  ])('%s', (_name, detail, caption, rest) => {
    expect(splitCaption(detail)).toEqual({ caption, rest });
  });

  it.each([[null], [[1]], ['text']])('leaves %j alone', (detail) => {
    expect(splitCaption(detail)).toEqual({ caption: null, rest: detail });
  });
});
