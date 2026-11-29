import { describe, expect, it } from 'vitest';
import { foldSummary, splitWeek, type CountedEntry } from './fold';

// 2026-11-16 is a Monday.
const WEEK = [
  '2026-11-16',
  '2026-11-17',
  '2026-11-18',
  '2026-11-19',
  '2026-11-20',
  '2026-11-21',
  '2026-11-22',
];

describe('splitWeek', () => {
  it.each([
    ['Monday is the focus: nothing folds', '2026-11-16', 'current', 0],
    ['Wednesday is the focus', '2026-11-18', 'current', 2],
    ['Sunday is the focus', '2026-11-22', 'current', 6],
    ['a past week folds every day', '2026-11-23', 'past', 7],
    ['a future week folds none', '2026-11-09', 'future', 0],
  ])('%s', (_name, focus, kind, foldedCount) => {
    const split = splitWeek(WEEK, focus);
    expect(split.kind).toBe(kind);
    expect(split.folded).toHaveLength(foldedCount);
    expect(split.folded.length + split.shown.length).toBe(7);
  });

  it('keeps the order and puts the focus day first among the shown days', () => {
    const split = splitWeek(WEEK, '2026-11-19');
    expect(split.folded).toEqual(WEEK.slice(0, 3));
    expect(split.shown).toEqual(WEEK.slice(3));
  });
});

const entry = (over: Partial<CountedEntry>): CountedEntry => ({
  plannedOn: '2026-11-16',
  mealId: null,
  recipeId: 'r1',
  slot: 'weeknight_meal',
  note: null,
  cookedId: null,
  ...over,
});

describe('foldSummary', () => {
  const MON_FRI = WEEK.slice(0, 5);
  it.each([
    [
      'the example: cooked, not marked, day off',
      MON_FRI,
      [
        entry({ plannedOn: '2026-11-16', cookedId: 'c1' }),
        entry({ plannedOn: '2026-11-17', cookedId: 'c2' }),
        entry({ plannedOn: '2026-11-18' }),
        entry({ plannedOn: '2026-11-19' }),
        entry({ plannedOn: '2026-11-20', recipeId: null, note: 'Day off' }),
      ],
      0,
      'Mon – Fri · 2 cooked · 2 not marked · 1 day off',
    ],
    ['a single day', WEEK.slice(0, 1), [entry({ cookedId: 'c1' })], 0, 'Mon · 1 cooked'],
    ['nothing planned', MON_FRI, [], 0, 'Mon – Fri · Nothing planned'],
    ['an unplanned cooked meal counts as cooked', WEEK.slice(0, 2), [], 1, 'Mon – Tue · 1 cooked'],
    [
      'extras, leftovers, and other notes are not counted',
      WEEK.slice(0, 2),
      [
        entry({ mealId: 'main', cookedId: null }),
        entry({ slot: 'leftovers' }),
        entry({ recipeId: null, note: 'Order in pizza' }),
      ],
      0,
      'Mon – Tue · Nothing planned',
    ],
    [
      'Day off ignores case and spacing, and counts a day once',
      WEEK.slice(0, 2),
      [
        entry({ recipeId: null, note: 'day  off' }),
        entry({ recipeId: null, note: 'Day off', slot: 'prep_session' }),
      ],
      0,
      'Mon – Tue · 1 day off',
    ],
    [
      'entries outside the folded days are ignored',
      WEEK.slice(0, 2),
      [entry({ plannedOn: '2026-11-20' })],
      0,
      'Mon – Tue · Nothing planned',
    ],
  ])('%s', (_name, days, entries, unplanned, expected) => {
    expect(foldSummary(days, entries, unplanned)).toBe(expected);
  });
});
