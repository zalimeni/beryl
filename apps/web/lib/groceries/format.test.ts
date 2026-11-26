import { describe, expect, it } from 'vitest';
import { formatLine, formatSince } from './format';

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

describe('formatLine', () => {
  it.each([
    [
      { title: 'Onions', amount_text: '3', status: 'pending' },
      'Onions · 3',
      'Waiting for the phone',
    ],
    [{ title: 'Milk', amount_text: null, status: 'claimed' }, 'Milk', 'Waiting for the phone'],
    [{ title: 'Milk', amount_text: '   ', status: 'on_list' }, 'Milk', 'On the list'],
    [
      { title: 'Coriander', amount_text: ' 2 bunches ', status: 'on_list' },
      'Coriander · 2 bunches',
      'On the list',
    ],
    [
      { title: 'Butter', amount_text: '200 g + 2 tbsp', status: 'bought' },
      'Butter · 200 g + 2 tbsp',
      'Bought',
    ],
  ] as const)('%j', (line, text, label) => {
    expect(formatLine(line)).toEqual({ text, label });
  });
});
