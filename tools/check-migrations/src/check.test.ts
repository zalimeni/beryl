import { describe, expect, it } from 'vitest';
import { checkMigrations, stampToMs, type MigrationSet } from './check';

const now = new Date('2026-11-16T12:00:00Z');
const base: MigrationSet = {
  '20261114155249_core_schema.sql': 'a',
  '20261115140000_grocery_sync.sql': 'b',
};

describe('checkMigrations', () => {
  it.each<[string, MigrationSet, string | null]>([
    ['no change', base, null],
    ['a new migration after the last', { ...base, '20261116100000_more.sql': 'c' }, null],
    ['a stamp one second after the last', { ...base, '20261115140001_next.sql': 'c' }, null],
    ['a stamp just under 24 hours ahead', { ...base, '20261117115959_soon.sql': 'c' }, null],
    ['an edited migration', { ...base, '20261114155249_core_schema.sql': 'x' }, 'content changed'],
    ['a deleted migration', { '20261114155249_core_schema.sql': 'a' }, 'missing here'],
    [
      'a renamed migration',
      { '20261114155249_core_schema.sql': 'a', '20261115140000_renamed.sql': 'b' },
      'missing here',
    ],
    [
      'a new migration before the last',
      { ...base, '20261115130000_early.sql': 'c' },
      'does not sort after',
    ],
    [
      'a new migration equal to the last stamp',
      { ...base, '20261115140000_grocery_sync2.sql': 'c' },
      null,
    ],
    ['a name with the wrong shape', { ...base, 'add_things.sql': 'c' }, 'does not match'],
    ['an upper-case description', { ...base, '20261116100000_More.sql': 'c' }, 'does not match'],
    ['a short stamp', { ...base, '2026111610000_more.sql': 'c' }, 'does not match'],
    ['a stamp over 24 hours ahead', { ...base, '20261117120001_far.sql': 'c' }, 'in the future'],
    ['a stamp that is not a date', { ...base, '20261316100000_bad.sql': 'c' }, 'not a valid'],
  ])('%s', (_label, head, expected) => {
    const problems = checkMigrations(base, head, now);
    if (expected === null) expect(problems).toEqual([]);
    else expect(problems.join('\n')).toContain(expected);
  });

  it('accepts any valid new migration when the base has none', () => {
    expect(checkMigrations({}, { '20261116100000_first.sql': 'a' }, now)).toEqual([]);
  });

  it('reports every problem, not only the first', () => {
    const head = { '20261115140000_grocery_sync.sql': 'z', '20261110000000_old.sql': 'c' };
    expect(checkMigrations(base, head, now)).toHaveLength(3);
  });
});

describe('stampToMs', () => {
  it.each([
    ['20261116120000', Date.UTC(2026, 10, 16, 12)],
    ['20240229000000', Date.UTC(2024, 1, 29)],
    ['20250229000000', NaN],
    ['20261116246000', NaN],
    ['not a stamp', NaN],
  ])('%s', (stamp, expected) => {
    expect(stampToMs(stamp)).toBe(expected);
  });
});
