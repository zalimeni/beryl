import { describe, expect, it } from 'vitest';
import {
  attentionTarget,
  fixLineHref,
  newIngredientsHref,
  NEW_INGREDIENTS_ID,
  readFixParams,
  recipeFixHref,
  recipeOnlyHref,
  recipesImportTarget,
  showMoreHref,
  toFixHref,
  TO_FIX_ID,
} from './redirects';

const ID = '0b9e6b70-8d3f-4a43-9a53-2a8f0b6f3c11';

describe('attentionTarget', () => {
  it('goes to the To fix section of Import', () => {
    expect(attentionTarget({})).toBe('/recipes/to-fix');
    expect(TO_FIX_ID).toBe('to-fix');
  });

  it('keeps the recipe pin', () => {
    expect(attentionTarget({ recipe: ID })).toBe(`/recipes/to-fix?recipe=${ID}`);
  });

  it('keeps the limit', () => {
    expect(attentionTarget({ limit: '30' })).toBe('/recipes/to-fix?limit=30');
  });

  it('keeps both, in a fixed order', () => {
    expect(attentionTarget({ limit: '20', recipe: ID })).toBe(
      `/recipes/to-fix?recipe=${ID}&limit=20`,
    );
  });

  it('uses the first value of a repeated parameter', () => {
    expect(attentionTarget({ recipe: [ID, 'other'] })).toBe(`/recipes/to-fix?recipe=${ID}`);
  });

  it('drops empty values and parameters it does not know', () => {
    expect(attentionTarget({ recipe: '', limit: '', url: 'https://example.com/', x: '1' })).toBe(
      '/recipes/to-fix',
    );
  });

  it('encodes a value, so it cannot add parameters or leave the page', () => {
    const target = attentionTarget({ recipe: 'a&url=https://evil.example/#x' });
    expect(target.startsWith('/recipes/to-fix?recipe=')).toBe(true);
    expect(new URL(target, 'https://app.invalid').searchParams.get('url')).toBeNull();
    expect(new URL(target, 'https://app.invalid').host).toBe('app.invalid');
  });
});

describe('recipesImportTarget', () => {
  it('goes to Import', () => {
    expect(recipesImportTarget({})).toBe('/import');
  });

  it('keeps the url value, encoded', () => {
    expect(recipesImportTarget({ url: 'https://example.com/a b?x=1&y=2' })).toBe(
      `/import?url=${encodeURIComponent('https://example.com/a b?x=1&y=2').replace(/%20/g, '+')}`,
    );
  });

  it('round-trips the url value exactly', () => {
    const url = 'https://example.com/recipes/soup?utm=a&b=c';
    const target = recipesImportTarget({ url });
    expect(new URL(target, 'https://app.invalid').searchParams.get('url')).toBe(url);
  });

  it('uses the first value and ignores empty and unknown ones', () => {
    expect(recipesImportTarget({ url: ['https://example.com/', 'x'] })).toContain('url=https');
    expect(recipesImportTarget({ url: '', recipe: ID })).toBe('/import');
  });
});

describe('links inside the app', () => {
  it('toFixHref points at the tab', () => {
    expect(toFixHref()).toBe('/recipes/to-fix');
    expect(toFixHref({ recipe: ID, limit: 20 })).toBe(`/recipes/to-fix?recipe=${ID}&limit=20`);
  });

  it('recipeFixHref pins the recipe and lands on it', () => {
    expect(recipeFixHref(ID)).toBe(`/recipes/to-fix?recipe=${ID}#recipe-${ID}`);
  });

  it('newIngredientsHref lands on the New ingredients section of the tab', () => {
    expect(NEW_INGREDIENTS_ID).toBe('new-ingredients');
    expect(newIngredientsHref()).toBe('/recipes/to-fix#new-ingredients');
  });

  it('showMoreHref asks for the next page and keeps the pin', () => {
    expect(showMoreHref(10, null)).toBe('/recipes/to-fix?limit=20');
    expect(showMoreHref(10, ID)).toBe(`/recipes/to-fix?recipe=${ID}&limit=20`);
  });

  it('showMoreHref stops at the largest limit', () => {
    expect(showMoreHref(100, null)).toBe('/recipes/to-fix?limit=100');
  });
});

describe('fixLineHref', () => {
  const LINE = '5b1c2d3e-4f50-4a61-8b72-9c83d4e5f601';
  it.each([
    [{}, `/recipes/${ID}?fix=${LINE}#line-${LINE}`],
    [{ focus: 'ingredient' as const }, `/recipes/${ID}?fix=${LINE}&focus=ingredient#line-${LINE}`],
    [{ focus: null }, `/recipes/${ID}?fix=${LINE}#line-${LINE}`],
  ])('builds %j', (options, href) => {
    expect(fixLineHref(ID, LINE, options)).toBe(href);
  });

  it.each([
    [{ fix: LINE }, { lineId: LINE, focus: null }],
    [
      { fix: LINE, focus: 'ingredient' },
      { lineId: LINE, focus: 'ingredient' },
    ],
    [
      { fix: [LINE, 'x'], focus: 'other' },
      { lineId: LINE, focus: null },
    ],
    [{ fix: 'not-an-id' }, { lineId: null, focus: null }],
    [{}, { lineId: null, focus: null }],
  ])('reads %j', (params, expected) => {
    expect(readFixParams(params)).toEqual(expected);
  });
});

describe('recipeOnlyHref', () => {
  it('shows only one recipe in the tab', () => {
    expect(recipeOnlyHref(ID)).toBe(`/recipes/to-fix?only=${ID}`);
  });
});
