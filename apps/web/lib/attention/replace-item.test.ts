import { describe, expect, it } from 'vitest';
import { isInstagramAddress, itemUrl, replaceTarget } from './replace-item';

const ID = '11111111-1111-4111-8111-111111111111';
const open = { kind: 'import_again', recipe_id: ID, resolved_at: null };

describe('replaceTarget', () => {
  it('reads the address and recipe of an open item', () => {
    expect(replaceTarget({ ...open, detail: { url: 'https://a.example/soup' } })).toEqual({
      url: 'https://a.example/soup',
      recipeId: ID,
    });
  });

  it.each([
    ['another kind', { ...open, kind: 'import_failed', detail: { url: 'https://a.example' } }],
    ['a resolved item', { ...open, resolved_at: 'now', detail: { url: 'https://a.example' } }],
    ['no recipe', { ...open, recipe_id: null, detail: { url: 'https://a.example' } }],
    ['no address', { ...open, detail: {} }],
    ['an address that is not a web address', { ...open, detail: { url: 'file:///etc' } }],
    ['detail that is not an object', { ...open, detail: 'https://a.example' }],
    ['an Instagram post', { ...open, detail: { url: 'https://www.instagram.com/p/AbC/' } }],
  ])('gives nothing for %s', (_name, row) => {
    expect(replaceTarget(row)).toBeNull();
  });
});

describe('isInstagramAddress and itemUrl', () => {
  it.each([
    ['https://instagram.com/p/x', true],
    ['https://www.instagram.com/p/x', true],
    ['https://notinstagram.com/p/x', false],
    ['https://a.example/instagram.com', false],
    ['nonsense', false],
  ])('isInstagramAddress(%s) is %s', (address, expected) => {
    expect(isInstagramAddress(address)).toBe(expected);
  });

  it('itemUrl ignores arrays and missing values', () => {
    expect(itemUrl([])).toBeNull();
    expect(itemUrl(null)).toBeNull();
    expect(itemUrl({ url: 3 })).toBeNull();
  });
});
