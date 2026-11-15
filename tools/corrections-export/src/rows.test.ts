import { describe, expect, it } from 'vitest';
import { cleanRow, hasAddress, type CleanRow } from './rows';
import { raw, reading } from './testing';

const ok = (row: ReturnType<typeof cleanRow>): CleanRow => {
  if ('rejected' in row) throw new Error(`rejected: ${row.rejected}`);
  return row;
};

describe('cleanRow', () => {
  it('keeps a good row, with a key that ignores case and spaces', () => {
    const row = ok(cleanRow(raw({ text: '  2 Cups   Flour ' })));
    expect(row).toMatchObject({
      text: '2 Cups Flour',
      key: '2 cups flour',
      kind: 'confirmed_right',
    });
    expect(row.parsed).toEqual({
      quantity: 2,
      quantityMax: null,
      unit: 'cup',
      item: 'flour',
      note: null,
      packageSize: null,
    });
  });

  it('strips control, zero-width, and bidirectional characters', () => {
    const row = ok(
      cleanRow(raw({ text: '2​ cups‮ flour\u0007', parsed: reading({ note: 'sifted⁦' }) })),
    );
    expect(row.text).toBe('2 cups flour');
    expect(row.parsed.note).toBe('sifted');
  });

  it.each([
    ['an address in the line', raw({ text: '2 cups flour from https://example.com' }), 'address'],
    ['www in the line', raw({ text: 'see www.example.org for flour' }), 'address'],
    [
      'an email in the note',
      raw({ text: '2 cups flour', parsed: reading({ note: 'ask a@b.co' }) }),
      'address',
    ],
    [
      'a bare domain in the ingredient',
      raw({ text: '1 egg', kind: 'matched_ingredient', corrected: { ingredient: 'shop.com' } }),
      'address',
    ],
    ['a line over 300 characters', raw({ text: `1 ${'a'.repeat(300)}` }), 'too-long'],
    [
      'a note over 300 characters',
      raw({ text: '1 egg', parsed: reading({ note: 'b'.repeat(301) }) }),
      'too-long',
    ],
    ['a blank line', raw({ text: ' ​ ' }), 'empty'],
    ['an unknown kind', raw({ text: '1 egg', kind: 'drop table' }), 'invalid'],
    ['a non-string line', { ...raw({ text: 'x' }), original_text: 5 }, 'invalid'],
    ['parsed that is not JSON', { ...raw({ text: '1 egg' }), parsed: '{nope' }, 'invalid'],
    ['parsed that is a list', { ...raw({ text: '1 egg' }), parsed: '[]' }, 'invalid'],
    ['a negative amount', raw({ text: '1 egg', parsed: reading({ quantity: -1 }) }), 'invalid'],
    [
      'an amount that is text',
      raw({ text: '1 egg', parsed: reading({ quantity: '1' }) }),
      'invalid',
    ],
    ['a huge amount', raw({ text: '1 egg', parsed: reading({ quantity: 1e9 }) }), 'invalid'],
    ['an unknown unit', raw({ text: '1 egg', parsed: reading({ unit: 'zorbs' }) }), 'invalid'],
    ['a bad date', { ...raw({ text: '1 egg' }), created_on: '2026-11-10; rm -rf /' }, 'invalid'],
    ['reasons that are not a list', { ...raw({ text: '1 egg' }), flag_reasons: '"x"' }, 'invalid'],
  ])('drops %s', (_name, row, reason) => {
    expect(cleanRow(row)).toEqual({ rejected: reason });
  });

  it('maps unknown flag reasons and odd versions to other', () => {
    const row = ok(
      cleanRow(raw({ text: '1 egg', reasons: ['alternative', '<b>x</b>'], version: '$(whoami)' })),
    );
    expect(row.flagReasons).toEqual(['alternative', 'other']);
    expect(row.parserVersion).toBe('other');
  });

  it('tells a missing corrected key from a cleared one', () => {
    const row = ok(
      cleanRow(raw({ text: '1 egg', kind: 'matched_ingredient', corrected: { quantity: null } })),
    );
    expect(row.corrected).toEqual({ quantity: null });
  });

  it('normalises a unit spelling to its key', () => {
    const row = ok(
      cleanRow(
        raw({
          text: '1 egg',
          kind: 'fixed_reading',
          corrected: { quantity: 1, quantityMax: null, unit: 'Tablespoons', note: null },
        }),
      ),
    );
    expect(row.corrected?.unit).toBe('tbsp');
  });
});

describe('hasAddress', () => {
  it.each([
    ['2 cups flour', false],
    ['1.5 oz butter', false],
    ['salt to taste, e.g. kosher', false],
    ['http://x', true],
    ['buy at shop.co.uk', true],
    ['me@home.net', true],
  ])('%s -> %s', (text, want) => {
    expect(hasAddress(text)).toBe(want);
  });
});
