import { describe, expect, it } from 'vitest';
import { connectorLastUsed } from './status';

const NOW = new Date('2026-11-30T12:00:00Z');

describe('connectorLastUsed', () => {
  it.each([
    ['no record', null, null],
    ['an unreadable time', 'soon', null],
    ['just now', '2026-11-30T11:59:50Z', 'just now'],
    ['a day ago', '2026-11-29T11:00:00Z', '1 day ago'],
    ['30 days ago', '2026-10-31T12:00:00Z', '30 days ago'],
    ['31 days ago', '2026-10-30T11:00:00Z', '31 days ago'],
    ['a year ago', '2025-11-30T12:00:00Z', '365 days ago'],
  ])('%s', (_name, lastUsedAt, expected) => {
    expect(connectorLastUsed(lastUsedAt, NOW)).toBe(expected);
  });
});
