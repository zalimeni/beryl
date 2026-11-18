import { describe, expect, it } from 'vitest';
import { isRecentlyCooked, rankOptions, type OptionCandidate } from './options';

const TODAY = '2026-11-18';
const c = (id: string, lastCookedOn: string | null, cookCount = 0): OptionCandidate => ({
  id,
  lastCookedOn,
  cookCount,
});

describe('isRecentlyCooked', () => {
  it.each([
    ['never cooked', null, 14, false],
    ['yesterday', '2026-11-17', 14, true],
    ['13 days ago', '2026-11-05', 14, true],
    ['exactly the window ago', '2026-11-04', 14, false],
    ['long ago', '2026-01-01', 14, false],
    ['across a month end', '2026-10-30', 21, true],
  ])('%s', (_name, last, window, expected) => {
    expect(isRecentlyCooked(last, TODAY, window)).toBe(expected);
  });
});

describe('rankOptions', () => {
  const ids = (list: readonly OptionCandidate[]) => list.map((x) => x.id);

  it.each([
    {
      name: 'a recipe cooked last week does not lead when alternatives exist',
      input: [c('a', '2026-11-11'), c('b', '2026-09-01'), c('c', null), c('d', '2026-10-01')],
      count: 3,
      want: ['c', 'b', 'd'],
    },
    {
      name: 'recent recipes fill the list only when needed, oldest first',
      input: [
        c('a', '2026-11-11'),
        c('b', '2026-11-16'),
        c('c', '2026-09-01'),
        c('d', '2026-11-01'),
      ],
      count: 4,
      want: ['c', 'd', 'a', 'b'],
    },
    {
      name: 'never cooked leads, then oldest',
      input: [c('a', '2026-01-01'), c('b', null), c('c', '2025-12-01')],
      count: 3,
      want: ['b', 'c', 'a'],
    },
    {
      name: 'ties go to fewer cooks, then id',
      input: [
        c('z', null, 0),
        c('b', '2026-01-01', 5),
        c('a', '2026-01-01', 5),
        c('m', '2026-01-01', 2),
      ],
      count: 4,
      want: ['z', 'm', 'a', 'b'],
    },
    {
      name: 'count is cut to five',
      input: ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => c(id, null)),
      count: 9,
      want: ['a', 'b', 'c', 'd', 'e'],
    },
    {
      name: 'count is raised to three',
      input: ['a', 'b', 'c', 'd'].map((id) => c(id, null)),
      count: 1,
      want: ['a', 'b', 'c'],
    },
    {
      name: 'fewer candidates than the count',
      input: [c('a', null)],
      count: 4,
      want: ['a'],
    },
    { name: 'no candidates', input: [], count: 3, want: [] },
  ])('$name', ({ input, count, want }) => {
    expect(ids(rankOptions(input, TODAY, 14, count))).toEqual(want);
  });

  it('gives the same list whatever the input order', () => {
    const input = [c('a', '2026-10-01'), c('b', '2026-10-01'), c('c', null), c('d', '2026-11-15')];
    const forward = ids(rankOptions(input, TODAY, 14, 4));
    expect(ids(rankOptions([...input].reverse(), TODAY, 14, 4))).toEqual(forward);
  });

  it('does not change its input', () => {
    const input = [c('b', '2026-10-01'), c('a', null)];
    rankOptions(input, TODAY, 14, 3);
    expect(ids(input)).toEqual(['b', 'a']);
  });
});
