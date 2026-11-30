import { describe, expect, it } from 'vitest';
import {
  chooseSuggestions,
  leftoverRecipeIds,
  offersInOrder,
  type SuggestionCandidate,
} from './select';

const today = '2026-11-25';
// Older ids were cooked longer ago, so they rank first.
const recipe = (
  id: string,
  lastCookedOn: string | null,
  courses: SuggestionCandidate['courses'] = ['main'],
): SuggestionCandidate => ({ id, title: id.toUpperCase(), lastCookedOn, cookCount: 1, courses });

const book = [
  recipe('a', '2026-01-01'),
  recipe('b', '2026-02-01'),
  recipe('c', '2026-03-01'),
  recipe('d', '2026-04-01'),
  recipe('e', '2026-05-01'),
  recipe('f', '2026-06-01'),
];
const ids = (offers: readonly { id: string }[]) => offers.map((o) => o.id);
const choose = (
  candidates: readonly SuggestionCandidate[],
  leftOut: string[],
  count = 4,
  course: 'main' | 'side' = 'main',
) => ids(chooseSuggestions(candidates, new Set(leftOut), course, today, 14, count));

describe('chooseSuggestions', () => {
  it.each([
    ['nothing planned', [], ['a', 'b', 'c', 'd']],
    ['the top one planned: the next comes in', ['a'], ['b', 'c', 'd', 'e']],
    ['two planned', ['a', 'b'], ['c', 'd', 'e', 'f']],
    ['one planned that was not suggested', ['f'], ['a', 'b', 'c', 'd']],
    ['all but three planned: what exists', ['a', 'b', 'c'], ['d', 'e', 'f']],
    ['everything planned', ['a', 'b', 'c', 'd', 'e', 'f'], []],
  ])('fills the list with %s', (_name, leftOut, expected) => {
    expect(choose(book, leftOut)).toEqual(expected);
  });

  it('brings the next ranked recipe in each time one is used', () => {
    const planned: string[] = [];
    const seen: string[][] = [];
    for (let i = 0; i < 3; i++) {
      const shown = choose(book, planned);
      seen.push(shown);
      planned.push(shown[0]!);
    }
    expect(seen).toEqual([
      ['a', 'b', 'c', 'd'],
      ['b', 'c', 'd', 'e'],
      ['c', 'd', 'e', 'f'],
    ]);
  });

  it.each([
    ['a book of two', book.slice(0, 2), 4, ['a', 'b']],
    ['a count of five', book, 5, ['a', 'b', 'c', 'd', 'e']],
    ['a count below three is cut up', book, 1, ['a', 'b', 'c']],
  ])('shows what exists with %s', (_name, candidates, count, expected) => {
    expect(choose(candidates, [], count)).toEqual(expected);
  });

  it.each([
    [
      'the course first, then no course',
      [recipe('s1', null, ['side']), recipe('u1', null, []), recipe('m1', null, ['main'])],
      ['s1', 'u1'],
    ],
    ['another course is never offered', [recipe('m1', null, ['main'])], []],
  ])('for a side: %s', (_name, candidates, expected) => {
    expect(choose(candidates, [], 4, 'side')).toEqual(expected);
  });
});

describe('chooseSuggestions with mains only', () => {
  it.each([
    [
      'no course is not offered',
      [recipe('m1', null, ['main']), recipe('u1', null, []), recipe('d1', null, ['dessert'])],
      ['m1'],
    ],
    [
      'mains keep their rank',
      [recipe('m2', '2026-02-01'), recipe('m1', '2026-01-01')],
      ['m1', 'm2'],
    ],
  ])('%s', (_name, candidates, expected) => {
    expect(ids(chooseSuggestions(candidates, new Set(), 'main', today, 14, 4, false))).toEqual(
      expected,
    );
  });
});

describe('leftoverRecipeIds', () => {
  const day = '2026-11-27'; // Thursday
  const weekStart = '2026-11-23'; // Monday
  const p = (recipeId: string, on: string) => ({ recipeId, on });

  it.each([
    [
      'Monday to Wednesday plans and last week cooked, newest first',
      [p('mon', '2026-11-23'), p('wed', '2026-11-25'), p('tue', '2026-11-24')],
      [p('last', '2026-11-22')],
      ['wed', 'tue', 'mon', 'last'],
    ],
    [
      'the leftover day and later days are left out',
      [p('thu', '2026-11-27'), p('fri', '2026-11-28'), p('tue', '2026-11-24')],
      [p('today', '2026-11-27')],
      ['tue'],
    ],
    [
      'cooked older than seven days is left out',
      [],
      [p('edge', '2026-11-20'), p('old', '2026-11-19')],
      ['edge'],
    ],
    ['planned days before the week are left out', [p('prev', '2026-11-22')], [], []],
    [
      'a recipe planned and cooked shows once',
      [p('x', '2026-11-24')],
      [p('x', '2026-11-24'), p('y', '2026-11-25')],
      ['y', 'x'],
    ],
    ['nothing planned or cooked', [], [], []],
  ])('%s', (_name, planned, cooked, expected) => {
    expect(leftoverRecipeIds(day, weekStart, planned, cooked)).toEqual(expected);
  });
});

describe('offersInOrder', () => {
  const recipes = [
    { id: 'a', title: 'A' },
    { id: 'b', title: 'B' },
  ];
  it.each([
    ['keeps the order of the ids', ['b', 'a'], ['b', 'a']],
    ['drops ids with no recipe, such as retired ones', ['z', 'a'], ['a']],
    ['no ids', [], []],
  ])('%s', (_name, wanted, expected) => {
    expect(ids(offersInOrder(wanted, recipes))).toEqual(expected);
  });
});
