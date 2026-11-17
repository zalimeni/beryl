import { describe, expect, it } from 'vitest';
import { decodeEntities, htmlToLines, htmlToText, textOf } from './html-text';

describe('decodeEntities', () => {
  it.each([
    ['Mac &amp; Cheese', 'Mac & Cheese'],
    ['it&#39;s', "it's"],
    ['it&#x27;s', "it's"],
    ['1 &frac12; cups', '1 \u00bd cups'],
    ['350&deg;F', '350\u00b0F'],
    ['a&nbsp;b', 'a\u00a0b'],
    ['&ndash; and &mdash;', '\u2013 and \u2014'],
    ['&#150;', '\u2013'],
    ['&unknownname; stays', '&unknownname; stays'],
    ['no entity & here', 'no entity & here'],
    ['&#0; and &#1114112; and &#xD800;', '\ufffd and \ufffd and \ufffd'],
    ['&amp;lt;', '&lt;'],
  ])('decodes %j', (input, expected) => {
    expect(decodeEntities(input)).toBe(expected);
  });
});

describe('decodeEntities with prototype names', () => {
  it.each([
    ['&constructor;'],
    ['&__proto__;'],
    ['&toString;'],
    ['&hasOwnProperty;'],
    ['&valueOf;'],
  ])('keeps %s as written', (input) => {
    expect(decodeEntities(input)).toBe(input);
    expect(decodeEntities(`a ${input} b`)).toBe(`a ${input} b`);
  });

  it.each([
    ['&amp;', '&'],
    ['&eacute;', '\u00e9'],
    ['&#233;', '\u00e9'],
    ['&#xe9;', '\u00e9'],
  ])('still decodes %s', (input, expected) => {
    expect(decodeEntities(input)).toBe(expected);
  });
});

describe('htmlToText', () => {
  it.each([
    ['plain text', 'plain text'],
    ['  lots   of \n\t space  ', 'lots of space'],
    ['<b>bold</b> and <i>italic</i>', 'bold and italic'],
    ['one<br>two<br/>three', 'one two three'],
    ['<p>One.</p><p>Two.</p>', 'One. Two.'],
    ['<a href="https://x.test/?a=1&b=2">link</a>', 'link'],
    ['&lt;i&gt;escaped&lt;/i&gt; tags', 'escaped tags'],
    ['bake at < 200 degrees', 'bake at < 200 degrees'],
    ['takes <5 minutes', 'takes <5 minutes'],
    ['a<!-- hidden -->b', 'ab'],
    ['zero\u200bwidth', 'zerowidth'],
    ['', ''],
  ])('reads %j', (input, expected) => {
    expect(htmlToText(input)).toBe(expected);
  });
});

describe('htmlToLines', () => {
  it('splits on line breaks and block tags and drops empty lines', () => {
    expect(htmlToLines('<ol><li>One</li><li>Two</li></ol>\r\n\r\nThree<br>Four')).toEqual([
      'One',
      'Two',
      'Three',
      'Four',
    ]);
  });
});

describe('textOf', () => {
  it('reads strings and ignores other values', () => {
    expect(textOf(' a &amp; b ')).toBe('a & b');
    expect(textOf(3)).toBe('');
    expect(textOf(Number.NaN)).toBe('');
    expect(textOf(null)).toBe('');
    expect(textOf({ name: 'x' })).toBe('');
    expect(textOf(['x'])).toBe('');
  });
});

const ch = (...codes: number[]) => String.fromCodePoint(...codes);

describe('text hygiene', () => {
  it.each([
    ['zero-width space', ch(0x200b)],
    ['zero-width non-joiner', ch(0x200c)],
    ['zero-width joiner', ch(0x200d)],
    ['word joiner', ch(0x2060)],
    ['byte order mark', ch(0xfeff)],
    ['left-to-right mark', ch(0x200e)],
    ['right-to-left override', ch(0x202e)],
    ['left-to-right embedding', ch(0x202a)],
    ['pop directional formatting', ch(0x202c)],
    ['right-to-left isolate', ch(0x2067)],
    ['pop directional isolate', ch(0x2069)],
    ['Arabic letter mark', ch(0x061c)],
    ['tag character', ch(0xe0041)],
    ['tag cancel', ch(0xe007f)],
    ['null', ch(0)],
    ['bell', ch(7)],
    ['escape', ch(0x1b)],
    ['delete', ch(0x7f)],
    ['C1 control', ch(0x85)],
    ['unpaired surrogate', String.fromCharCode(0xd800)],
    ['noncharacter', ch(0xffff)],
  ])('removes a %s', (_name, bad) => {
    expect(htmlToText(`bake${bad} well`)).toBe('bake well');
    expect(htmlToText(`${bad}${bad}`)).toBe('');
  });

  it('removes the same characters when they arrive as character references', () => {
    expect(htmlToText('a&#8238;b&#x200B;c&#x2066;d&#917505;e')).toBe('abcde');
  });

  it('keeps tabs, form feeds, and line breaks as spacing', () => {
    expect(htmlToText(`a${ch(9)}b${ch(0x0c)}c${ch(0x0b)}d`)).toBe('a b c d');
    expect(htmlToLines(`a${ch(0x0a)}b`)).toEqual(['a', 'b']);
  });

  it('treats other spaces as spacing', () => {
    expect(htmlToText(`a${ch(0xa0)}${ch(0x2003)}${ch(0x2028)}b`)).toBe('a b');
  });

  it('normalises to NFC', () => {
    const decomposed = `cafe${ch(0x301)}`;
    expect(decomposed).not.toBe(decomposed.normalize('NFC'));
    expect(htmlToText(decomposed)).toBe(`caf${ch(0xe9)}`);
    expect(htmlToText('&#101;&#769;')).toBe(ch(0xe9));
  });

  it('keeps ordinary non-Latin text and emoji', () => {
    expect(htmlToText(`${ch(0x1f372)} soup ${ch(0x3053, 0x3093, 0x306b, 0x3061, 0x306f)}`)).toBe(
      `${ch(0x1f372)} soup ${ch(0x3053, 0x3093, 0x306b, 0x3061, 0x306f)}`,
    );
  });

  it('strips markup that sits inside other markup', () => {
    expect(htmlToText('<<b>script>alert(1)</script>')).toBe('alert(1)');
    expect(htmlToText('<<<b>i>s>x')).toBe('x');
    expect(htmlToText('<scr<b>ipt>x')).toBe('x');
  });

  it('strips markup revealed by one decode, and decodes only once', () => {
    expect(htmlToText('&lt;b&gt;x&lt;/b&gt;')).toBe('x');
    expect(htmlToText('&lt;&lt;i&gt;b&gt;x')).toBe('x');
    expect(htmlToText('&amp;lt;b&amp;gt;x')).toBe('&lt;b&gt;x');
    expect(htmlToText('&amp;amp;')).toBe('&amp;');
  });

  it('never leaves a tag, whatever the input', () => {
    const inputs = [
      '<<<<<<b>b>b>b>b>b>x',
      '&lt;'.repeat(50) + 'b&gt;'.repeat(50),
      '<'.repeat(1000) + 'a>',
      '<img src=x onerror=alert(1)//',
      '<!-- never closed <b>x</b>',
    ];
    for (const input of inputs) expect(htmlToText(input)).not.toMatch(/<\/?[a-z][^<>]*>/i);
  });

  it('treats an unclosed comment as running to the end', () => {
    expect(htmlToText('keep <!-- drop this')).toBe('keep');
  });
});
