import { describe, expect, it } from 'vitest';
import { overridesAfterUndo, planLineRemoval, recipeToInput } from './line-removal';
import type { RecipeRow } from './types';

const lines = [
  { position: 0, section: null, original_text: '2 onions', buy_as: null },
  { position: 1, section: null, original_text: 'zzz garbage', buy_as: null },
  { position: 2, section: 'sauce', original_text: '1 tsp cumin', buy_as: null },
];

const garlic = (position: number, buy_as: 'pantry' | 'whole' | null) => ({
  position,
  section: null,
  original_text: '1 clove garlic',
  buy_as,
});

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

  it('returns the removed line kind for Undo', () => {
    const kinded = [{ ...lines[0]!, buy_as: 'pantry' as const }, ...lines.slice(1)];
    const plan = planLineRemoval(kinded, 0, '2 onions');
    expect(plan.ok && plan.removedBuyAs).toBe('pantry');
    expect(plan.ok && plan.overrides).toEqual([]);
  });

  it('keeps each remaining line its own kind when identical lines shift', () => {
    // The first of two identical lines goes. The second keeps its own kind.
    const plan = planLineRemoval([garlic(0, 'pantry'), garlic(1, 'whole')], 0, '1 clove garlic');
    expect(plan.ok && plan.overrides).toEqual([
      { text: '1 clove garlic', occurrence: 1, kind: 'whole' },
    ]);
  });

  it('sends no override for a remaining line that has none', () => {
    const plan = planLineRemoval([garlic(0, 'pantry'), garlic(1, null)], 0, '1 clove garlic');
    expect(plan.ok && plan.overrides).toEqual([]);
  });

  it.each([
    [9, 'x', 'not-found'],
    [1, '2 onions', 'changed'],
  ])('refuses position %i with text %s (%s)', (position, text, reason) => {
    expect(planLineRemoval(lines, position, text)).toEqual({ ok: false, reason });
  });
});

describe('overridesAfterUndo', () => {
  it('puts the removed line kind back at its place', () => {
    const current = [{ ...lines[0]!, buy_as: 'whole' as const }, lines[2]!];
    expect(
      overridesAfterUndo(current, { position: 1, originalText: 'zzz garbage', buyAs: 'pantry' }),
    ).toEqual([
      { text: '2 onions', occurrence: 1, kind: 'whole' },
      { text: 'zzz garbage', occurrence: 1, kind: 'pantry' },
    ]);
  });

  it('keeps identical lines apart after a first line comes back', () => {
    // Before: garlic pantry, garlic whole. After the removal: garlic whole.
    const overrides = overridesAfterUndo([garlic(0, 'whole')], {
      position: 0,
      originalText: '1 clove garlic',
      buyAs: 'pantry',
    });
    expect(overrides).toEqual([
      { text: '1 clove garlic', occurrence: 1, kind: 'pantry' },
      { text: '1 clove garlic', occurrence: 2, kind: 'whole' },
    ]);
  });

  it('sends nothing for a removed line that had no kind', () => {
    expect(
      overridesAfterUndo([lines[0]!], { position: 1, originalText: 'x', buyAs: null }),
    ).toEqual([]);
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
    });
  });
});
