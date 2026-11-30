import { describe, expect, it } from 'vitest';
import { connectorStatus } from './status';

const NOW = new Date('2026-11-30T12:00:00Z');

describe('connectorStatus', () => {
  it.each([
    ['never used', null, { connected: false, lastUsed: null }],
    ['an unreadable time', 'soon', { connected: false, lastUsed: null }],
    ['just now', '2026-11-30T11:59:50Z', { connected: true, lastUsed: 'just now' }],
    ['a day ago', '2026-11-29T11:00:00Z', { connected: true, lastUsed: '1 day ago' }],
    ['30 days ago', '2026-10-31T12:00:00Z', { connected: true, lastUsed: '30 days ago' }],
    ['31 days ago', '2026-10-30T11:00:00Z', { connected: false, lastUsed: '31 days ago' }],
  ])('%s', (_name, lastUsedAt, expected) => {
    expect(connectorStatus(lastUsedAt, NOW)).toEqual(expected);
  });
});
