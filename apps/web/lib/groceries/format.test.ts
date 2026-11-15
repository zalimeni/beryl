import { describe, expect, it } from 'vitest';
import { formatSince } from './format';

const NOW = new Date('2026-11-15T12:00:00Z');

describe('formatSince', () => {
  it.each([
    [null, null],
    ['not a date', null],
    ['2026-11-15T12:00:30Z', 'just now'],
    ['2026-11-15T11:59:31Z', 'just now'],
    ['2026-11-15T11:59:00Z', '1 minute ago'],
    ['2026-11-15T11:15:00Z', '45 minutes ago'],
    ['2026-11-15T11:00:00Z', '1 hour ago'],
    ['2026-11-14T13:00:00Z', '23 hours ago'],
    ['2026-11-14T12:00:00Z', '1 day ago'],
    ['2026-11-01T12:00:00Z', '14 days ago'],
  ])('%j reads %j', (iso, expected) => {
    expect(formatSince(iso, NOW)).toBe(expected);
  });
});
