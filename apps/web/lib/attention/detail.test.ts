import { describe, expect, it } from 'vitest';
import { detailEntries, humanizeKey, MAX_ENTRIES, truncate, VALUE_MAX, webAddress } from './detail';

describe('humanizeKey', () => {
  it.each([
    ['original_text', 'Original text'],
    ['originalText', 'Original text'],
    ['batch-id', 'Batch id'],
    ['URL', 'Url'],
    ['link', 'Link'],
    ['', 'Detail'],
    ['___', 'Detail'],
  ])('%j becomes %j', (key, expected) => {
    expect(humanizeKey(key)).toBe(expected);
  });

  it('shortens a very long key', () => {
    expect(humanizeKey('k'.repeat(200)).length).toBeLessThanOrEqual(40);
  });
});

describe('webAddress', () => {
  it.each([
    ['https://example.test/a?b=1', 'https://example.test/a?b=1'],
    ['http://example.test', 'http://example.test/'],
    ['  https://example.test/x  ', 'https://example.test/x'],
    ['javascript:alert(1)', null],
    ['JavaScript:alert(1)', null],
    ['data:text/html,<script>alert(1)</script>', null],
    ['vbscript:x', null],
    ['file:///etc/passwd', null],
    ['ftp://example.test', null],
    ['//example.test/a', null],
    ['/relative/path', null],
    ['example.test', null],
    ['see https://example.test for more', null],
    ['', null],
    ['   ', null],
  ])('%j gives %j', (value, expected) => {
    expect(webAddress(value)).toBe(expected);
  });
});

describe('detailEntries', () => {
  it('turns keys into labels and keeps the order', () => {
    expect(detailEntries({ original_text: '2 cups flour', batch: 'b-1' })).toEqual([
      {
        label: 'Original text',
        value: '2 cups flour',
        full: '2 cups flour',
        cut: false,
        href: null,
      },
      { label: 'Batch', value: 'b-1', full: 'b-1', cut: false, href: null },
    ]);
  });

  it('links only http and https values', () => {
    const entries = detailEntries({
      link: 'https://example.test/recipe',
      bad: 'javascript:alert(1)',
      text: 'https://example.test is the site',
    });
    expect(entries.map((e) => e.href)).toEqual(['https://example.test/recipe', null, null]);
    // The unsafe value is still shown, as plain text.
    expect(entries[1]?.value).toBe('javascript:alert(1)');
  });

  it('does not link a web address that is not a string', () => {
    expect(detailEntries({ n: 5, ok: true })).toEqual([
      { label: 'N', value: '5', full: '5', cut: false, href: null },
      { label: 'Ok', value: 'true', full: 'true', cut: false, href: null },
    ]);
  });

  it('skips empty values', () => {
    expect(detailEntries({ a: null, b: undefined, c: '', d: '   ', e: 0, f: false })).toEqual([
      { label: 'E', value: '0', full: '0', cut: false, href: null },
      { label: 'F', value: 'false', full: 'false', cut: false, href: null },
    ]);
  });

  it('shows objects and arrays as JSON text, not as markup', () => {
    expect(detailEntries({ list: [1, 'two'], inner: { a: '<b>x</b>' } })).toEqual([
      { label: 'List', value: '[1,"two"]', full: '[1,"two"]', cut: false, href: null },
      {
        label: 'Inner',
        value: '{"a":"<b>x</b>"}',
        full: '{"a":"<b>x</b>"}',
        cut: false,
        href: null,
      },
    ]);
  });

  it('keeps HTML in a value as text for the view to escape', () => {
    expect(detailEntries({ note: '<script>alert(1)</script>' })[0]?.value).toBe(
      '<script>alert(1)</script>',
    );
  });

  it('cuts a long value', () => {
    const [entry] = detailEntries({ big: 'x'.repeat(VALUE_MAX * 2) });
    expect(entry?.value).toHaveLength(VALUE_MAX);
    expect(entry?.value.endsWith('…')).toBe(true);
  });

  it('caps the number of rows', () => {
    const many = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`k${i}`, 'v']));
    expect(detailEntries(many)).toHaveLength(MAX_ENTRIES);
  });

  it.each([[null], [undefined], ['text'], [5], [[1, 2]], [true]])(
    'gives no rows for %j',
    (value) => {
      expect(detailEntries(value)).toEqual([]);
    },
  );

  it('handles a key that looks like a prototype property', () => {
    const detail = JSON.parse('{"__proto__": "x", "constructor": "y"}') as unknown;
    expect(detailEntries(detail).map((e) => e.value)).toEqual(['x', 'y']);
  });
});

describe('long values', () => {
  it.each([
    [0, false],
    [VALUE_MAX - 1, false],
    [VALUE_MAX, false],
    [VALUE_MAX + 1, true],
    [5000, true],
  ])('a value of %i characters is cut: %s', (length, cut) => {
    const text = 'a'.repeat(length);
    const [entry] = detailEntries({ note: text || 'x' });
    const expected = text || 'x';
    expect(entry?.cut).toBe(cut);
    expect(entry?.full).toBe(expected);
    expect(entry?.value).toHaveLength(Math.min(expected.length, VALUE_MAX));
  });

  it('keeps all 5,000 characters in full while showing 500', () => {
    const text = 'ab'.repeat(2500);
    const [entry] = detailEntries({ original_text: text });
    expect(entry?.value).toHaveLength(500);
    expect(entry?.value.endsWith('…')).toBe(true);
    expect(entry?.full).toBe(text);
    expect(entry?.full).toHaveLength(5000);
  });

  it.each([
    ['short', 'short'],
    ['x'.repeat(VALUE_MAX), 'x'.repeat(VALUE_MAX)],
    ['x'.repeat(VALUE_MAX + 1), `${'x'.repeat(VALUE_MAX - 1)}…`],
  ])('truncate gives the expected text', (text, expected) => {
    expect(truncate(text)).toBe(expected);
  });
});
