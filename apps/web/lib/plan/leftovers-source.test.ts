import { describe, expect, it } from 'vitest';
import { leftoversSource, type SourceRow } from './leftovers-source';

const row = (over: Partial<SourceRow>): SourceRow => ({
  id: 'a',
  plannedOn: '2026-11-23',
  slot: 'weeknight_meal',
  recipeId: 'r1',
  recipeTitle: 'Chilli',
  ...over,
});

describe('leftoversSource', () => {
  const left = row({ id: 'l', plannedOn: '2026-11-25', slot: 'leftovers' });
  it.each([
    ['an earlier cook of the recipe', [row({})], { recipeTitle: 'Chilli', day: '2026-11-23' }],
    [
      'the latest of two earlier cooks',
      [row({ plannedOn: '2026-11-22' }), row({ id: 'b', plannedOn: '2026-11-24' })],
      { recipeTitle: 'Chilli', day: '2026-11-24' },
    ],
    ['a later cook', [row({ plannedOn: '2026-11-26' })], null],
    ['the same day', [row({ plannedOn: '2026-11-25' })], null],
    ['another recipe', [row({ recipeId: 'r2' })], null],
    ['only other leftovers', [row({ slot: 'leftovers' })], null],
    ['nothing planned', [], null],
  ])('finds %s', (_name, rows, expected) => {
    expect(leftoversSource(left, rows)).toEqual(expected);
  });

  it.each([
    ['a cooked meal', row({ slot: 'weeknight_meal' })],
    ['a note', row({ slot: 'leftovers', recipeId: null })],
  ])('has no source for %s', (_name, entry) => {
    expect(leftoversSource(entry, [row({ plannedOn: '2026-11-20' })])).toBeNull();
  });
});
