import { describe, expect, it } from 'vitest';
import { buildCatalogIndex } from '../ingredients/match';
import {
  checkDraft,
  DRAFT_LIMITS,
  ingredientRows,
  sourceUrlVariants,
  type RecipeDraft,
} from './draft';

const DRAFT: RecipeDraft = {
  title: ' Soup ',
  sourceName: 'Recipes Example',
  sourceUrl: 'https://recipes.example/soup',
  servings: 4,
  activeMinutes: 30,
  ingredients: ['1 onion', ' ', '2 carrots'],
  steps: ['1. Chop.', 'Cook\nslowly.', ''],
};

describe('checkDraft', () => {
  it('keeps a good draft and cleans it', () => {
    expect(checkDraft(DRAFT)).toEqual({
      ok: true,
      ingredientsText: '1 onion\n2 carrots',
      recipe: {
        title: 'Soup',
        source_name: 'Recipes Example',
        source_url: 'https://recipes.example/soup',
        servings: 4,
        active_minutes: 30,
        steps: ['Chop.', 'Cook slowly.'],
      },
    });
  });

  it.each([
    ['a blank title', { title: '  ' }],
    ['a long title', { title: 'a'.repeat(DRAFT_LIMITS.title + 1) }],
    [
      'too many lines',
      { ingredients: Array<string>(DRAFT_LIMITS.ingredientLines + 1).fill('1 egg') },
    ],
    ['long ingredient text', { ingredients: ['a'.repeat(DRAFT_LIMITS.ingredientsText + 1)] }],
    ['long steps', { steps: ['a'.repeat(DRAFT_LIMITS.stepsText + 1)] }],
    ['too many steps', { steps: Array<string>(DRAFT_LIMITS.steps + 1).fill('Stir.') }],
  ])('refuses %s', (_name, change: Partial<RecipeDraft>) => {
    expect(checkDraft({ ...DRAFT, ...change }).ok).toBe(false);
  });

  it('accepts exactly the step count limit', () => {
    expect(
      checkDraft({ ...DRAFT, steps: Array<string>(DRAFT_LIMITS.steps).fill('Stir.') }).ok,
    ).toBe(true);
  });

  it.each([
    [{ servings: 0 }, 'servings', null],
    [{ servings: 1001 }, 'servings', null],
    [{ servings: 2.5 }, 'servings', null],
    [{ activeMinutes: -1 }, 'active_minutes', null],
    [{ activeMinutes: 10_081 }, 'active_minutes', null],
    [{ sourceUrl: 'javascript:alert(1)' }, 'source_url', null],
    [{ sourceUrl: 'not a url' }, 'source_url', null],
    [{ sourceName: 'a'.repeat(201) }, 'source_name', null],
    [{ sourceName: '' }, 'source_name', null],
  ])('empties a bad optional field %j', (change, key, value) => {
    const check = checkDraft({ ...DRAFT, ...change });
    expect(check.ok && check.recipe[key as keyof typeof check.recipe]).toBe(value);
  });
});

describe('ingredientRows', () => {
  it('matches items to the catalog and flags the rest', () => {
    const index = buildCatalogIndex([{ id: 'onion-id', name: 'onion', aliases: [] }]);
    const rows = ingredientRows('1 onion\n2 widgets', index);
    expect(rows.map((row) => [row.original_text, row.canonical_ingredient_id])).toEqual([
      ['1 onion', 'onion-id'],
      ['2 widgets', null],
    ]);
    expect(rows[1]?.needs_review).toBe(true);
  });
});

describe('sourceUrlVariants', () => {
  it.each([
    [['https://a.example/x'], ['https://a.example/x', 'https://a.example/x/']],
    [['https://a.example/x/#top'], ['https://a.example/x/', 'https://a.example/x']],
    [['https://a.example/'], ['https://a.example/']],
    [['ftp://a.example/x', 'nope', null], []],
  ])('%j gives %j', (input, expected) => {
    expect(sourceUrlVariants(input)).toEqual(expected);
  });
});
