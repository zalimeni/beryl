import { describe, expect, it } from 'vitest';
import { buildCatalogIndex } from '../match';
import type { Fixture } from './fixtures';
import { appFlagStats, evaluateFixtures } from './evaluate';
import { catalogEntries, renderReport } from './report';
import { CURATED_SETS } from './fixtures';

const fixture = (raw: string): Fixture => ({
  id: raw,
  raw,
  shape: 'plain',
  quantity: null,
  unit: null,
  item: null,
  note: null,
  assert: [],
});

const index = buildCatalogIndex(
  catalogEntries([
    { name: 'butter', aliases: [] },
    { name: 'green onion', aliases: ['scallion'] },
  ]),
);

describe('app-level flags', () => {
  it.each([
    ['1 cup butter', false, []],
    ['2 scallions', false, []],
    ['1 cup dragon fruit', true, ['unmatched-item']],
    ['salt and pepper', true, ['multi-item', 'unmatched-item']],
  ])('%s: flagged in app %s', (raw, flagged, reasons) => {
    const [o] = evaluateFixtures([fixture(raw)], index);
    expect(o?.appFlagged).toBe(flagged);
    expect(o?.appReasons).toEqual(reasons);
  });

  it('leaves the app fields unset without a catalog', () => {
    const [o] = evaluateFixtures([fixture('1 cup dragon fruit')]);
    expect(o?.appFlagged).toBeUndefined();
  });

  it('never flags fewer lines in the app than the parser alone', () => {
    const outcomes = evaluateFixtures(
      ['1 cup butter', '1 cup dragon fruit', 'salt and pepper'].map(fixture),
      index,
    );
    const stats = appFlagStats(outcomes);
    expect(stats).toMatchObject({ total: 3, parserFlagged: 1, appFlagged: 2, onlyUnmatched: 1 });
  });

  it('adds the app column and the comparison table only with a catalog', () => {
    const sets = CURATED_SETS.slice(0, 1);
    const plain = renderReport(sets);
    const withCatalog = renderReport(sets, [{ name: 'butter', aliases: [] }]);
    expect(plain.tables).toHaveLength(4);
    expect(withCatalog.tables).toHaveLength(5);
    expect(withCatalog.tables[1]).toContain('Flagged in app');
    expect(plain.tables[1]).not.toContain('Flagged in app');
  });
});
