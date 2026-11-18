import { describe, expect, it } from 'vitest';
import { dateLabel, dayLabel, planVersusActualLabel, weekRangeLabel } from './format';

describe('dayLabel', () => {
  it.each([
    ['2026-11-16', 'Monday 16 November'],
    ['2026-11-22', 'Sunday 22 November'],
    ['2027-01-01', 'Friday 1 January'],
  ])('%s is %s', (date, expected) => {
    expect(dayLabel(date)).toBe(expected);
  });
});

describe('dateLabel', () => {
  it.each([
    ['2026-11-16', '16 Nov 2026'],
    ['2027-01-01', '1 Jan 2027'],
  ])('%s is %s', (date, expected) => {
    expect(dateLabel(date)).toBe(expected);
  });
});

describe('weekRangeLabel', () => {
  it.each([
    ['2026-11-16', '2026-11-22', '16 Nov 2026 to 22 Nov 2026'],
    ['2026-12-28', '2027-01-03', '28 Dec 2026 to 3 Jan 2027'],
  ])('%s to %s', (first, last, expected) => {
    expect(weekRangeLabel(first, last)).toBe(expected);
  });
});

describe('planVersusActualLabel', () => {
  const summary = (planned: number, cooked: number, missed: number, unplanned: number) => ({
    planned,
    cooked,
    missed,
    upcoming: planned - cooked - missed,
    unplanned,
  });

  it.each([
    [summary(0, 0, 0, 0), null],
    [summary(1, 0, 0, 0), 'Cooked 0 of 1 planned meal.'],
    [summary(4, 2, 1, 1), 'Cooked 2 of 4 planned meals. 1 not cooked. 1 unplanned meal cooked.'],
    [summary(0, 0, 0, 2), '2 unplanned meals cooked.'],
    [summary(3, 3, 0, 0), 'Cooked 3 of 3 planned meals.'],
  ])('%o', (input, expected) => {
    expect(planVersusActualLabel(input)).toBe(expected);
  });
});
