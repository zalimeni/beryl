import { describe, expect, it } from 'vitest';
import { exceedsDepth, extractJsonLdBlocks, parseJsonLdBlock, readJsonLd } from './json-ld';

const script = (body: string, attributes = 'type="application/ld+json"') =>
  `<script ${attributes}>${body}</script>`;

describe('extractJsonLdBlocks', () => {
  it('finds every JSON-LD block in order', () => {
    const html = `<head>${script('{"a":1}')}<script>var x;</script>${script('{"b":2}')}</head>`;
    expect(extractJsonLdBlocks(html)).toEqual(['{"a":1}', '{"b":2}']);
  });

  it.each([
    'type="application/ld+json"',
    "type='application/ld+json'",
    'type=application/ld+json',
    'TYPE="Application/LD+JSON"',
    'id="x" type="application/ld+json" class="y"',
    'type="application/ld+json; charset=utf-8"',
    'data-note="a > b" type="application/ld+json"',
  ])('accepts script attributes %s', (attributes) => {
    expect(extractJsonLdBlocks(script('{}', attributes))).toEqual(['{}']);
  });

  it.each([
    'type="text/javascript"',
    'type="application/json"',
    '',
    'data-type="application/ld+json"',
  ])('ignores script attributes %j', (attributes) => {
    expect(extractJsonLdBlocks(script('{}', attributes))).toEqual([]);
  });

  it('accepts a closing tag with odd case and spacing', () => {
    expect(extractJsonLdBlocks('<SCRIPT type="application/ld+json">{}</SCRIPT >')).toEqual(['{}']);
  });

  it('skips scripts inside HTML comments', () => {
    const html = `<!-- ${script('{"hidden":1}')} -->${script('{"shown":1}')}`;
    expect(extractJsonLdBlocks(html)).toEqual(['{"shown":1}']);
  });

  it('does not read markup that sits inside another script', () => {
    const html = `<script>var s = "<script type='application/ld+json'>{}";</script>${script('{"ok":1}')}`;
    expect(extractJsonLdBlocks(html)).toEqual(['{"ok":1}']);
  });

  it('ignores tags that only start with script', () => {
    expect(extractJsonLdBlocks('<scripts type="application/ld+json">{}</scripts>')).toEqual([]);
  });

  it('keeps a block that is cut off by the end of the page', () => {
    expect(extractJsonLdBlocks('<script type="application/ld+json">{"a":1}')).toEqual(['{"a":1}']);
  });

  it('copes with an unclosed comment or open tag', () => {
    expect(extractJsonLdBlocks('<!-- never closed <script type="application/ld+json">{}')).toEqual(
      [],
    );
    expect(extractJsonLdBlocks('<script type="application/ld+json"')).toEqual([]);
  });

  it('returns nothing for a page without scripts', () => {
    expect(extractJsonLdBlocks('<html><body>hi</body></html>')).toEqual([]);
    expect(extractJsonLdBlocks('')).toEqual([]);
  });
});

describe('parseJsonLdBlock', () => {
  it.each([
    ['plain object', '{"a":1}', { a: 1 }],
    ['plain array', '[{"a":1}]', [{ a: 1 }]],
    ['surrounding whitespace', '\n  {"a":1}  \n', { a: 1 }],
    ['byte order mark', '\ufeff{"a":1}', { a: 1 }],
    ['comment wrapper', '<!-- {"a":1} -->', { a: 1 }],
    ['CDATA wrapper', '<![CDATA[{"a":1}]]>', { a: 1 }],
    ['commented CDATA wrapper', '/*<![CDATA[*/{"a":1}/*]]>*/', { a: 1 }],
    ['line-commented CDATA wrapper', '//<![CDATA[\n{"a":1}\n//]]>', { a: 1 }],
    ['junk before and after', 'var x = 1; {"a":1} ;', { a: 1 }],
    ['raw newline in a string', '{"a":"one\ntwo"}', { a: 'one\ntwo' }],
    ['raw tab in a string', '{"a":"one\ttwo"}', { a: 'one\ttwo' }],
    ['escaped quotes kept', '{"a":"say \\"hi\\"\ntoday"}', { a: 'say "hi"\ntoday' }],
    ['HTML-escaped JSON', '{&quot;a&quot;:&quot;b&quot;}', { a: 'b' }],
  ])('reads %s', (_name, text, expected) => {
    expect(parseJsonLdBlock(text)).toEqual(expected);
  });

  it.each([
    ['empty', ''],
    ['not json', 'this is not json'],
    ['trailing comma', '{"a":[1,]}'],
    ['cut off', '{"a":[1,2'],
    ['a bare number', '42'],
    ['a bare string', '"hello"'],
    ['null', 'null'],
  ])('gives undefined for %s', (_name, text) => {
    expect(parseJsonLdBlock(text)).toBeUndefined();
  });
});

describe('readJsonLd', () => {
  it('skips a bad block and keeps the others', () => {
    const html = [
      '<script type="application/ld+json">{ broken</script>',
      '<script type="application/ld+json">{"a":1}</script>',
      '<script type="application/ld+json"></script>',
      '<script type="application/ld+json">[{"b":2}]</script>',
    ].join('');
    expect(readJsonLd(html)).toEqual({ values: [{ a: 1 }, [{ b: 2 }]], skipped: false });
  });
});

describe('exceedsDepth', () => {
  it('counts nesting of objects and arrays', () => {
    expect(exceedsDepth('[[[]]]', 3)).toBe(false);
    expect(exceedsDepth('[[[]]]', 2)).toBe(true);
    expect(exceedsDepth('{"a":{"b":[{"c":1}]}}', 4)).toBe(false);
    expect(exceedsDepth('{"a":{"b":[{"c":1}]}}', 3)).toBe(true);
  });

  it('ignores brackets inside strings, escapes included', () => {
    expect(exceedsDepth('{"a":"[[[[[[[[[["}', 1)).toBe(false);
    expect(exceedsDepth('{"a":"\\"[[[[[["}', 1)).toBe(false);
  });

  it('copes with unbalanced input and very long input', () => {
    expect(exceedsDepth(']]]]][', 1)).toBe(false);
    expect(exceedsDepth('['.repeat(2_000_000))).toBe(true);
  });

  it('makes parseJsonLdBlock refuse a deep block', () => {
    const deep = '['.repeat(100_000) + ']'.repeat(100_000);
    expect(parseJsonLdBlock(deep)).toBeUndefined();
    expect(parseJsonLdBlock('['.repeat(10) + ']'.repeat(10))).toEqual([[[[[[[[[[]]]]]]]]]]);
  });
});

describe('readJsonLd limits', () => {
  const block = (body: string) => `<script type="application/ld+json">${body}</script>`;

  it('reports a skipped block', () => {
    const huge = block(`{"a":"${'x'.repeat(600_000)}"}`);
    expect(readJsonLd(huge + block('{"b":1}'))).toEqual({ values: [{ b: 1 }], skipped: true });
  });

  it('reads no more than 20 blocks', () => {
    const html = Array.from({ length: 25 }, (_, index) => block(`{"n":${index}}`)).join('');
    const result = readJsonLd(html);
    expect(result.values).toHaveLength(20);
    expect(result.skipped).toBe(true);
  });

  it('reports nothing skipped on an ordinary page', () => {
    expect(readJsonLd(block('{"a":1}')).skipped).toBe(false);
  });
});

describe('parseJsonLdBlock on long white space', () => {
  const LONG = 500_000;

  it.each([
    ['spaces after the JSON', `{"a":1}${' '.repeat(LONG)}`],
    ['spaces before the JSON', `${' '.repeat(LONG)}{"a":1}`],
    ['spaces inside a comment wrapper', `<!--${' '.repeat(LONG)}{"a":1}${' '.repeat(LONG)}-->`],
    ['spaces before a CDATA close', `<![CDATA[{"a":1}${' '.repeat(LONG)}]]>`],
    ['tabs and newlines after the JSON', `{"a":1}${'\t\n'.repeat(LONG / 2)}`],
  ])('stays fast with %s', (_name, text) => {
    const started = performance.now();
    const parsed = parseJsonLdBlock(text);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(parsed).toEqual({ a: 1 });
  });

  it('stays fast when the white space ends in something that is not a wrapper', () => {
    const started = performance.now();
    parseJsonLdBlock(`{"a":1}${' '.repeat(LONG)}x`);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it.each([
    ['space before the close', '<!-- {"a":1}   -->', { a: 1 }],
    ['space before the CDATA close', '<![CDATA[{"a":1} \n ]]>', { a: 1 }],
    ['space inside the commented CDATA close', '/*<![CDATA[*/{"a":1} /* ]]> */', { a: 1 }],
    ['line comment CDATA close with space', '//<![CDATA[\n{"a":1}\n //  ]]>', { a: 1 }],
  ])('still unwraps %s', (_name, text, expected) => {
    expect(parseJsonLdBlock(text)).toEqual(expected);
  });
});
