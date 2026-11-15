import { describe, expect, it } from 'vitest';
import { formatDate } from './dates';

describe('formatDate', () => {
  it.each([
    ['2026-11-15T03:04:05Z', undefined, 'Nov 15, 2026'],
    ['2026-11-15T03:04:05Z', null, 'Nov 15, 2026'],
    ['2026-11-15T03:04:05Z', '', 'Nov 15, 2026'],
    ['2026-11-15T03:04:05Z', 'UTC', 'Nov 15, 2026'],
    // Late evening in New York is already the next day in UTC.
    ['2026-11-15T03:04:05Z', 'America/New_York', 'Nov 14, 2026'],
    ['2026-11-15T20:00:00Z', 'Pacific/Auckland', 'Nov 16, 2026'],
    // An alias Intl knows is used as it is.
    ['2026-11-15T20:00:00Z', 'Asia/Calcutta', 'Nov 16, 2026'],
    ['2026-11-15T03:04:05Z', 'Not/AZone', 'Nov 15, 2026'],
    ['2026-01-02T23:59:59.999Z', 'UTC', 'Jan 2, 2026'],
    ['not a date', 'America/New_York', ''],
    ['', null, ''],
  ])('%j in %j gives %j', (iso, zone, expected) => {
    expect(formatDate(iso, zone)).toBe(expected);
  });
});
