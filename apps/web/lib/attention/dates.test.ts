import { describe, expect, it } from 'vitest';
import { formatDate } from './dates';

describe('formatDate', () => {
  it.each([
    ['2026-11-15T03:04:05Z', 'Nov 15, 2026'],
    ['2026-01-02T23:59:59.999Z', 'Jan 2, 2026'],
    ['not a date', ''],
    ['', ''],
  ])('%j gives %j', (iso, expected) => {
    expect(formatDate(iso)).toBe(expected);
  });
});
