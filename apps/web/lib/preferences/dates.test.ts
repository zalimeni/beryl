import { describe, expect, it } from 'vitest';
import { formatDate } from './dates';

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
