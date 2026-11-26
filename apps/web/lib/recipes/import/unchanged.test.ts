import type { RecipeIngredientRow } from '@beryl/core';
import { describe, expect, it } from 'vitest';
import { isUnchanged, type StoredRecipe } from './unchanged';
import type { RecipeInput } from '../validate';

const row = (over: Partial<RecipeIngredientRow> = {}): RecipeIngredientRow => ({
  position: 0,
  section: null,
  original_text: '1 cup water',
  quantity: 1,
  quantity_max: null,
  unit: 'cup',
  canonical_ingredient_id: 'c1',
  note: null,
  needs_review: false,
  item: 'water',
  flag_only_unmatched: false,
  ...over,
});

const input = (over: Partial<RecipeInput> = {}): RecipeInput => ({
  title: 'Soup',
  sourceName: 'Site',
  sourceUrl: 'https://a.example/soup',
  servings: 4,
  activeMinutes: 15,
  unattendedMinutes: null,
  role: 'either',
  status: 'keep',
  rating: null,
  notes: null,
  ingredients: '1 cup water',
  steps: 'Boil.\nServe.',
  tags: ['soup'],
  courses: ['main'],
  excludeFromFixtures: false,
  ...over,
});

const stored = (over: Partial<StoredRecipe> = {}): StoredRecipe => ({
  title: 'Soup',
  source_name: 'Site',
  source_url: 'https://a.example/soup',
  servings: 4,
  steps: ['Boil.', 'Serve.'],
  notes: null,
  active_minutes: 15,
  unattended_minutes: null,
  role: 'either',
  status: 'keep',
  rating: null,
  tags: ['soup'],
  courses: ['main'],
  exclude_from_fixtures: false,
  lines: [row()],
  ...over,
});

describe('isUnchanged', () => {
  it('is true for the same values, with numbers as text and an item in other case', () => {
    expect(isUnchanged(stored(), input(), [row()])).toBe(true);
    const text = stored({ lines: [{ ...row(), quantity: '1' as never, item: ' Water ' }] });
    expect(isUnchanged(text, input(), [row()])).toBe(true);
  });

  it.each<[string, Partial<StoredRecipe>]>([
    ['the title', { title: 'Soup 2' }],
    ['the source address', { source_url: null }],
    ['the servings', { servings: 6 }],
    ['the steps', { steps: ['Boil.'] }],
    ['the notes', { notes: 'x' }],
    ['the tags', { tags: [] }],
    ['the courses', { courses: [] }],
    ['the status', { status: 'retired' }],
    ['a line', { lines: [row({ unit: 'tbsp' })] }],
    ['the line count', { lines: [] }],
    ['a flag', { lines: [row({ needs_review: true })] }],
    ['the matched ingredient', { lines: [row({ canonical_ingredient_id: null })] }],
  ])('is false when %s differs', (_name, over) => {
    expect(isUnchanged(stored(over), input(), [row()])).toBe(false);
  });
});
