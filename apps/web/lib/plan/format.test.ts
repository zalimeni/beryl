import { describe, expect, it } from 'vitest';
import { dayLabel, weekRangeLabel } from './format';

describe('dayLabel', () => {
  it.each([
    ['2026-11-16', 'Monday 16 November'],
    ['2026-11-22', 'Sunday 22 November'],
    ['2027-01-01', 'Friday 1 January'],
  ])('%s is %s', (date, expected) => {
    expect(dayLabel(date)).toBe(expected);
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
