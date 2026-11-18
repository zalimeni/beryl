import { describe, expect, it } from 'vitest';
import { dailyKey, isRecentlyCooked, rankOptions, type OptionCandidate } from './options';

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

const byDaily = (ids: string[], today = TODAY) =>
  [...ids].sort((a, b) => dailyKey(a, today) - dailyKey(b, today));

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
      name: 'ties go to fewer cooks, then the daily shuffle',
      input: [
        c('z', null, 0),
        c('b', '2026-01-01', 5),
        c('a', '2026-01-01', 5),
        c('m', '2026-01-01', 2),
      ],
      count: 4,
      want: ['z', 'm', ...byDaily(['a', 'b'])],
    },
    {
      name: 'count is cut to five',
      input: ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => c(id, null)),
      count: 9,
      want: byDaily(['a', 'b', 'c', 'd', 'e', 'f', 'g']).slice(0, 5),
    },
    {
      name: 'count is raised to three',
      input: ['a', 'b', 'c', 'd'].map((id) => c(id, null)),
      count: 1,
      want: byDaily(['a', 'b', 'c', 'd']).slice(0, 3),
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

  const fresh = Array.from({ length: 12 }, (_, i) => c(`recipe-${i}`, null));

  it.each([
    ['2026-11-18', '2026-11-18', true],
    ['2026-11-18', '2026-11-19', false],
    ['2026-11-18', '2026-12-18', false],
  ])('never-cooked order on %s vs %s is the same: %s', (dayA, dayB, same) => {
    const a = ids(rankOptions(fresh, dayA, 14, 5));
    const b = ids(rankOptions([...fresh].reverse(), dayB, 14, 5));
    expect(a.join() === b.join()).toBe(same);
  });

  it('recipes cooked last week still do not lead whatever the day', () => {
    const input = [c('old', '2026-11-11'), ...fresh];
    for (const day of ['2026-11-18', '2026-11-19', '2026-11-20']) {
      expect(ids(rankOptions(input, day, 14, 3))).not.toContain('old');
    }
  });
});
