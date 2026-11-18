import { describe, expect, it } from 'vitest';
import {
  addDays,
  isCalendarDate,
  isPlanDate,
  planWeek,
  startOfWeek,
  weekdayOfDate,
  weekStartsOnFor,
} from './week';

// 2026-11-16 is a Monday.

describe('isCalendarDate', () => {
  it.each([
    ['2026-11-16', true],
    ['2024-02-29', true],
    ['2026-02-29', false],
    ['2026-13-01', false],
    ['2026-11-16T00:00', false],
    ['16/11/2026', false],
    ['', false],
    [20261116, false],
    [null, false],
  ])('%j is %s', (value, expected) => {
    expect(isCalendarDate(value)).toBe(expected);
  });
});

describe('isPlanDate', () => {
  it.each([
    ['2000-01-01', true],
    ['2199-12-31', true],
    ['1999-12-31', false],
    ['2200-01-01', false],
    ['9999-12-31', false],
  ])('%s is %s', (value, expected) => {
    expect(isPlanDate(value)).toBe(expected);
  });
});

describe('weekStartsOnFor', () => {
  it.each([
    [null, 1],
    [undefined, 1],
    [1, 1],
    [6, 6],
    [7, 7],
  ])('planning day %j starts the week on %i', (planningDay, expected) => {
    expect(weekStartsOnFor(planningDay)).toBe(expected);
  });

  it('rejects a planning day that is not a weekday', () => {
    expect(() => weekStartsOnFor(8)).toThrow(RangeError);
  });
});

describe('startOfWeek', () => {
  it.each([
    ['Monday of a Monday week', '2026-11-16', 1, '2026-11-16'],
    ['Sunday of a Monday week', '2026-11-22', 1, '2026-11-16'],
    ['Wednesday of a Saturday week', '2026-11-18', 6, '2026-11-14'],
    ['Saturday of a Saturday week', '2026-11-21', 6, '2026-11-21'],
    ['across a month end', '2026-12-02', 1, '2026-11-30'],
    ['across a year end', '2027-01-01', 1, '2026-12-28'],
    ['across a leap day', '2028-03-01', 1, '2028-02-28'],
  ])('%s', (_name, date, startsOn, expected) => {
    expect(startOfWeek(date, startsOn)).toBe(expected);
  });

  it.each([0, 8, 1.5])('rejects the start day %s', (startsOn) => {
    expect(() => startOfWeek('2026-11-16', startsOn)).toThrow(RangeError);
  });
});

describe('addDays', () => {
  it.each([
    ['2026-11-16', 6, '2026-11-22'],
    ['2026-11-16', -7, '2026-11-09'],
    ['2026-12-31', 1, '2027-01-01'],
    ['2026-03-29', 1, '2026-03-30'],
  ])('%s plus %i is %s', (date, count, expected) => {
    expect(addDays(date, count)).toBe(expected);
  });
});

describe('weekdayOfDate', () => {
  it.each([
    ['2026-11-16', 1],
    ['2026-11-22', 7],
    ['2000-01-01', 6],
  ])('%s is weekday %i', (date, expected) => {
    expect(weekdayOfDate(date)).toBe(expected);
  });
});

describe('planWeek', () => {
  const today = '2026-11-18';

  it.each([
    ['no week asked for', undefined, '2026-11-16', true],
    ['a date in this week', '2026-11-22', '2026-11-16', true],
    ['a date in the next week', '2026-11-23', '2026-11-23', false],
    ['a date in a past week', '2026-11-01', '2026-10-26', false],
    ['not a date', 'next', '2026-11-16', true],
    ['an impossible date', '2026-02-30', '2026-11-16', true],
    ['a date out of range', '2300-01-01', '2026-11-16', true],
    ['an array', ['2026-11-23'], '2026-11-16', true],
  ])('%s', (_name, requested, start, holdsToday) => {
    const week = planWeek(requested, today, 1);
    expect(week.start).toBe(start);
    expect(week.holdsToday).toBe(holdsToday);
  });

  it('lists seven days and the neighbouring weeks', () => {
    expect(planWeek(undefined, today, 6)).toEqual({
      start: '2026-11-14',
      days: [
        '2026-11-14',
        '2026-11-15',
        '2026-11-16',
        '2026-11-17',
        '2026-11-18',
        '2026-11-19',
        '2026-11-20',
      ],
      previous: '2026-11-07',
      next: '2026-11-21',
      holdsToday: true,
    });
  });
});
