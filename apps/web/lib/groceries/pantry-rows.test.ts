import { describe, expect, it } from 'vitest';
import { buildPantryRows } from './pantry-rows';

const facts = (name: string, lasts: 'fast' | 'normal' | 'slow' = 'normal') => ({
  name,
  buyAs: 'pantry' as const,
  lasts,
});
const catalog = {
  a: facts('cumin'),
  b: facts('flour'),
  c: facts('paprika'),
  d: facts('salt'),
  e: facts('oil', 'slow'),
};
const at = '2026-11-25T09:00:00Z';

describe('buildPantryRows', () => {
  it('drops salt and sorts out first, then by name, with unset last', () => {
    const rows = buildPantryRows(
      catalog,
      {
        a: { level: 'some', checkedAt: at },
        b: { level: 'out', checkedAt: at },
        d: { level: 'some', checkedAt: at },
      },
      {},
      'smart',
    );
    expect(rows.map((r) => r.name)).toEqual(['flour', 'cumin', 'oil', 'paprika']);
  });

  it.each([
    ['smart, three cooks', 'smart', [1, 1, 1], 'low', true],
    ['smart, two cooks', 'smart', [1, 1], 'some', false],
    ['never: the last answer shows', 'never', [1, 1, 1], 'some', false],
    ['always: the last answer shows', 'always', [1, 1, 1], 'some', false],
  ] as const)('%s', (_n, mode, uses, level, probablyLow) => {
    const [row] = buildPantryRows(
      { a: catalog.a },
      { a: { level: 'some', checkedAt: at } },
      { a: uses },
      mode,
    );
    expect(row).toMatchObject({ level, probablyLow });
  });

  it('honours lasts: slow needs five uses', () => {
    const [row] = buildPantryRows(
      { e: catalog.e },
      { e: { level: 'some', checkedAt: at } },
      { e: [1, 1, 1, 1] },
      'smart',
    );
    expect(row).toMatchObject({ level: 'some', lasts: 'slow' });
  });

  it('shows an unset item with no level', () => {
    expect(buildPantryRows({ c: catalog.c }, {}, {}, 'smart')[0]).toMatchObject({
      level: null,
      probablyLow: false,
    });
  });
});
