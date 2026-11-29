import { describe, expect, it } from 'vitest';
import { canOfferReplace, isInstagramAddress, itemUrl, replaceTarget } from './replace-item';

const ID = '11111111-1111-4111-8111-111111111111';
const open = { kind: 'import_again', recipe_id: ID, resolved_at: null };

const saved = 'https://a.example/soup';

describe('replaceTarget', () => {
  it('reads the saved address of the recipe, not the address on the item', () => {
    expect(
      replaceTarget({
        ...open,
        detail: { url: 'https://other.example/' },
        recipe_source_url: saved,
      }),
    ).toEqual({ url: saved, recipeId: ID });
  });

  it.each([
    ['another kind', { ...open, kind: 'import_failed' }],
    ['a resolved item', { ...open, resolved_at: 'now' }],
    ['no recipe', { ...open, recipe_id: null }],
    ['a recipe with no address', { ...open, recipe_source_url: null }],
    ['an address that is not a web address', { ...open, recipe_source_url: 'file:///etc' }],
    ['an Instagram post', { ...open, recipe_source_url: 'https://www.instagram.com/p/AbC/' }],
  ])('gives nothing for %s', (_name, row) => {
    expect(replaceTarget({ detail: {}, recipe_source_url: saved, ...row })).toBeNull();
  });
});

describe('canOfferReplace', () => {
  it.each([
    ['an open item with a web address', open, { url: saved }, true],
    ['a resolved item', { ...open, resolved_at: 'now' }, { url: saved }, false],
    ['no address', open, {}, false],
    ['an Instagram post', open, { url: 'https://www.instagram.com/p/x/' }, false],
  ])('is right for %s', (_name, row, detail, expected) => {
    expect(canOfferReplace({ ...row, detail })).toBe(expected);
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
