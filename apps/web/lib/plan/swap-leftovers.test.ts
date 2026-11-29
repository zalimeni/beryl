import { describe, expect, it } from 'vitest';
import type { SourceRow } from './leftovers-source';
import { leftoversOf } from './swap-leftovers';

const row = (over: Partial<SourceRow>): SourceRow => ({
  id: 'a',
  plannedOn: '2026-11-23',
  slot: 'weeknight_meal',
  recipeId: 'r1',
  recipeTitle: 'Chilli',
  ...over,
});
const left = (id: string, plannedOn: string, over: Partial<SourceRow> = {}) =>
  row({ id, plannedOn, slot: 'leftovers', ...over });

describe('leftoversOf', () => {
  const entry = row({});
  it.each([
    ['none planned', [entry], []],
    ['one later leftovers of the recipe', [entry, left('l1', '2026-11-25')], ['l1']],
    [
      'two, oldest first',
      [entry, left('l2', '2026-11-26'), left('l1', '2026-11-25')],
      ['l1', 'l2'],
    ],
    ['leftovers of another recipe', [entry, left('l1', '2026-11-25', { recipeId: 'r2' })], []],
    ['leftovers on an earlier day', [entry, left('l1', '2026-11-22')], []],
    ['leftovers on the same day', [entry, left('l1', '2026-11-23')], []],
    [
      'a later cook takes the leftovers after it',
      [entry, row({ id: 'b', plannedOn: '2026-11-24' }), left('l1', '2026-11-25')],
      [],
    ],
    [
      'leftovers between two cooks belong to the first',
      [
        entry,
        left('l1', '2026-11-24'),
        row({ id: 'b', plannedOn: '2026-11-25' }),
        left('l2', '2026-11-26'),
      ],
      ['l1'],
    ],
    [
      'another meal of the recipe stays on the same day',
      [entry, row({ id: 'b', slot: 'prep_session' }), left('l1', '2026-11-25')],
      [],
    ],
  ])('%s', (_name, rows, expected) => {
    expect(leftoversOf(entry, rows).map((r) => r.id)).toEqual(expected);
  });

  it.each([
    ['a leftovers entry', row({ slot: 'leftovers' })],
    ['a note', row({ recipeId: null, recipeTitle: '' })],
  ])('finds nothing for %s', (_name, subject) => {
    expect(leftoversOf(subject, [subject, left('l1', '2026-11-25')])).toEqual([]);
  });
});
