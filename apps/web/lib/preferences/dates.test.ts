import { describe, expect, it } from 'vitest';
import { formatDate, resolveToday, utcDate } from './dates';

const now = new Date('2026-11-16T03:30:00Z');

describe('utcDate', () => {
  it.each([
    ['2026-11-16T00:00:00Z', '2026-11-16'],
    ['2026-11-16T23:59:59Z', '2026-11-16'],
    ['2028-02-29T12:00:00Z', '2028-02-29'],
  ])('reads %s as %s', (iso, expected) => {
    expect(utcDate(new Date(iso))).toBe(expected);
  });
});

describe('resolveToday', () => {
  it.each([
    ['the same day', '2026-11-16'],
    ['the day before (a zone behind UTC)', '2026-11-15'],
    ['the day after (a zone ahead of UTC)', '2026-11-17'],
  ])('uses a sent date on %s', (_name, sent) => {
    expect(resolveToday(sent, now)).toBe(sent);
  });

  it.each([
    ['two days away', '2026-11-18'],
    ['a long way off', '1999-01-01'],
    ['an impossible date', '2026-02-30'],
    ['a wrong format', '16/11/2026'],
    ['a timestamp', '2026-11-16T00:00:00Z'],
    ['an empty string', ''],
    ['null', null],
    ['undefined', undefined],
    ['a number', 20261116],
  ])('falls back to the server date for %s', (_name, sent) => {
    expect(resolveToday(sent, now)).toBe('2026-11-16');
  });

  it('works across a month and a year boundary', () => {
    const newYear = new Date('2027-01-01T01:00:00Z');
    expect(resolveToday('2026-12-31', newYear)).toBe('2026-12-31');
    expect(resolveToday('2027-01-02', newYear)).toBe('2027-01-02');
    expect(resolveToday('2027-01-03', newYear)).toBe('2027-01-01');
  });
});

describe('formatDate', () => {
  it.each([
    ['2026-11-22', 'Sun, Nov 22, 2026'],
    ['2028-02-29', 'Tue, Feb 29, 2028'],
    ['2027-01-01', 'Fri, Jan 1, 2027'],
  ])('formats %s', (value, expected) => {
    expect(formatDate(value)).toBe(expected);
  });

  it('returns anything that is not a date unchanged', () => {
    expect(formatDate('soon')).toBe('soon');
    expect(formatDate('2026-02-30')).toBe('2026-02-30');
  });
});
