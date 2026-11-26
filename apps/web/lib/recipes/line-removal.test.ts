import { describe, expect, it } from 'vitest';
import { planLineRemoval, recipeToInput } from './line-removal';
import type { RecipeRow } from './types';

const lines = [
  { position: 0, section: null, original_text: '2 onions' },
  { position: 1, section: null, original_text: 'zzz garbage' },
  { position: 2, section: 'sauce', original_text: '1 tsp cumin' },
];

describe('planLineRemoval', () => {
  it.each([
    [0, '2 onions', 'zzz garbage\nSauce:\n1 tsp cumin'],
    [1, 'zzz garbage', '2 onions\nSauce:\n1 tsp cumin'],
    [2, '1 tsp cumin', '2 onions\nzzz garbage'],
  ])('removing position %i keeps the rest', (position, text, remaining) => {
    const plan = planLineRemoval(lines, position, text);
    expect(plan).toMatchObject({ ok: true, remaining });
  });

  it('keeps the full text for Undo', () => {
    const plan = planLineRemoval(lines, 1, 'zzz garbage');
    expect(plan.ok && plan.before).toBe('2 onions\nzzz garbage\nSauce:\n1 tsp cumin');
  });

  it.each([
    [9, 'x', 'not-found'],
    [1, '2 onions', 'changed'],
  ])('refuses position %i with text %s (%s)', (position, text, reason) => {
    expect(planLineRemoval(lines, position, text)).toEqual({ ok: false, reason });
  });
});

describe('recipeToInput', () => {
  it('carries the fields and swaps the ingredients text', () => {
    const row = {
      title: 'Chilli',
      source_name: null,
      source_url: null,
      servings: 4,
      active_minutes: 20,
      unattended_minutes: null,
      role: 'dinner',
      status: 'keep',
      rating: 4,
      notes: 'n',
      steps: ['Chop.', 'Cook.'],
      tags: ['spicy'],
      courses: ['main'],
      exclude_from_fixtures: false,
    } as unknown as RecipeRow;
    expect(recipeToInput(row, 'A')).toMatchObject({
      title: 'Chilli',
      ingredients: 'A',
      steps: 'Chop.\nCook.',
      tags: ['spicy'],
      courses: ['main'],
      rating: 4,
    });
  });
});
