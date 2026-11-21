import { describe, expect, it } from 'vitest';
import {
  importFailedItem,
  partialRecipeItem,
  safeAddress,
  shouldRecordImportFailure,
} from './attention';
import { validateAttentionInput } from '../../attention/validate';

describe('importFailedItem', () => {
  it('describes a failed fetch', () => {
    expect(importFailedItem('https://recipes.example/soup', 'http-404', false)).toEqual({
      kind: 'import_failed',
      summary: 'Import from a web address did not finish.',
      detail: { url: 'https://recipes.example/soup', reason: 'http-404' },
    });
  });

  it('describes a page with no recipe data', () => {
    const item = importFailedItem('https://recipes.example/soup', 'no-recipe', true);
    expect(item.summary).toBe('Import found no recipe data on the page.');
    expect(item.detail).toEqual({ url: 'https://recipes.example/soup', reason: 'no-recipe' });
  });

  it('describes a page behind a paywall', () => {
    const item = importFailedItem('https://recipes.example/soup', 'paywalled', true);
    expect(item.summary).toBe('Import found a recipe behind a paywall.');
    expect(item.detail).toEqual({ url: 'https://recipes.example/soup', reason: 'paywalled' });
  });

  it('is accepted by the attention validator', () => {
    expect(
      validateAttentionInput(importFailedItem('not a url', 'invalid-url-invalid-url', false)).ok,
    ).toBe(true);
  });
});

describe('shouldRecordImportFailure', () => {
  // One case for each FetchFailure kind, as importRecipe turns it into a reason.
  it.each([
    ['invalid-url-invalid-url', false, false],
    ['invalid-url-not-http', false, false],
    ['blocked', false, false],
    ['timeout', false, false],
    ['too-large', false, false],
    ['not-html', false, false],
    ['http-404', false, true],
    ['http-503', false, true],
    ['too-many-redirects', false, false],
    ['unreachable', false, false],
    ['no-recipe', true, true],
    ['paywalled', true, true],
  ])('reason %s, noRecipe %s records: %s', (reason, noRecipe, expected) => {
    expect(shouldRecordImportFailure(reason, noRecipe)).toBe(expected);
  });
});

describe('safeAddress', () => {
  it('drops credentials and fragment', () => {
    expect(safeAddress('https://user:pw@recipes.example/a?x=1#top')).toBe(
      'https://recipes.example/a?x=1',
    );
  });

  it('shortens text that is not an address', () => {
    expect(safeAddress('x'.repeat(500))).toHaveLength(100);
  });

  it('shortens a very long address', () => {
    expect(safeAddress(`https://recipes.example/${'a'.repeat(900)}`)).toHaveLength(500);
  });
});

describe('partialRecipeItem', () => {
  const id = '3f2b8c1e-6a4d-4e0b-9d57-1c2a3b4c5d6e';

  it('links the recipe and holds the address without credentials', () => {
    expect(partialRecipeItem(id, 'https://u:p@recipes.example/a#top')).toEqual({
      kind: 'capture_incomplete',
      summary: 'Recipe may be incomplete: the site shows only a preview.',
      detail: { reason: 'preview-only', url: 'https://recipes.example/a' },
      recipeId: id,
    });
  });

  it('leaves the address out when the recipe has none', () => {
    expect(partialRecipeItem(id, null).detail).toEqual({ reason: 'preview-only' });
  });

  it('is accepted by the attention validator', () => {
    expect(validateAttentionInput(partialRecipeItem(id, 'https://recipes.example/a')).ok).toBe(
      true,
    );
  });
});
