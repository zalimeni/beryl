import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderCatalogJson } from '../../catalog/json';
import {
  CATALOG_GROWTH_MIGRATIONS,
  STARTER_CATALOG_MIGRATION,
} from '../../catalog/starter-catalog-sql';
import { componentParts, NO_PARTS } from '../component';
import { buildCatalogIndex } from '../match';
import { parseIngredientLine } from '../parse';
import { flagging, reviewReasonsWithMatch } from '../rows';
import type { Fixture } from './fixtures';
import { appFlagStats, evaluateFixtures } from './evaluate';
import { catalogEntries, renderReport, type CatalogFileEntry } from './report';
import { CURATED_SETS, loadFixtures } from './fixtures';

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
    { name: 'cumin', aliases: [] },
    { name: 'paprika', aliases: [] },
  ]),
);

describe('app-level flags', () => {
  it.each([
    ['1 cup butter', false, []],
    ['2 scallions', false, []],
    ['1 cup dragon fruit', true, ['unmatched-item']],
    ['salt and pepper', true, ['multi-item', 'unmatched-item']],
    ['1 tsp cumin and paprika', true, ['multi-item']],
    ['cumin & butter', true, ['multi-item']],
    ['cumin and dragon fruit', true, ['multi-item', 'unmatched-item']],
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

describe('two ingredients in one line, with the starter catalog and its growth', () => {
  const read = (path: string): string =>
    readFileSync(fileURLToPath(new URL(`../../../../../${path}`, import.meta.url)), 'utf8');
  const file = JSON.parse(
    renderCatalogJson(...[STARTER_CATALOG_MIGRATION, ...CATALOG_GROWTH_MIGRATIONS].map(read)),
  ) as CatalogFileEntry[];
  const starter = buildCatalogIndex(catalogEntries(file));

  // Vague words are not catalog items, so a line that holds one stays "not in the catalog".
  it.each([
    ['salt and pepper', ['multi-item']],
    ['cumin and paprika', ['multi-item']],
    ['1/2 tsp each ground cumin and paprika', ['multi-item']],
    ['salt and spice', ['multi-item', 'unmatched-item']],
    ['cumin and seasoning', ['multi-item', 'unmatched-item']],
    ['spice', ['unmatched-item']],
    ['seasoning', ['unmatched-item']],
    ['fruit', ['unmatched-item']],
  ])('%s gives %j', (raw, reasons) => {
    const [o] = evaluateFixtures([fixture(raw)], starter);
    expect(o?.appReasons).toEqual(reasons);
  });
});

describe('equipment lines in the tuning sets', () => {
  // The labellers marked these lines "Equipment, not an ingredient line." They are
  // uncertain, so they are not in the headline tables. Only tuning sets are read here.
  const tuning = CURATED_SETS.filter((set) => !set.blind);
  const equipmentLines = tuning
    .flatMap((set) => loadFixtures(set.name))
    .filter((f) => f.shape === 'not-ingredient' && /equipment/i.test(f.uncertainReason ?? ''));
  const empty = buildCatalogIndex(catalogEntries([{ name: 'butter', aliases: [] }]));

  it('finds some', () => {
    expect(equipmentLines.length).toBeGreaterThan(0);
  });

  it('gives each one `equipment` and never `unmatched-item`', () => {
    const outcomes = evaluateFixtures(equipmentLines, empty);
    for (const o of outcomes) {
      expect(o.appReasons, o.fixture.id).toContain('equipment');
      expect(o.appReasons, o.fixture.id).not.toContain('unmatched-item');
    }
    expect(appFlagStats(outcomes)).toMatchObject({ unmatched: 0, equipment: outcomes.length });
  });
});

describe('component lines in the tuning sets', () => {
  // Lines that name a part the recipe makes itself. They are uncertain, so they are not in
  // the headline tables. Only tuning sets are read here.
  const componentLines = CURATED_SETS.filter((set) => !set.blind)
    .flatMap((set) => loadFixtures(set.name))
    .filter((f) => f.shape === 'component');
  const parts = componentParts({ sectionNames: ['sauce', 'dressing', 'marinade'] });

  it('finds some', () => {
    expect(componentLines.length).toBeGreaterThan(0);
  });

  it('gives each one `component` and no flag, with the recipe headings known', () => {
    for (const f of componentLines) {
      const parsed = parseIngredientLine(f.raw);
      // "the above" needs the line's own section: say it sits under the last heading.
      const reasons = reviewReasonsWithMatch(
        { ...parsed, section: 'marinade' },
        { id: null, method: 'none' },
        parts,
      );
      expect(reasons, f.raw).toContain('component');
      expect(flagging(reasons), f.raw).toEqual([]);
    }
  });

  it('flags every one as not in the catalog when no heading is known', () => {
    for (const f of componentLines) {
      const parsed = parseIngredientLine(f.raw);
      const reasons = reviewReasonsWithMatch(parsed, { id: null, method: 'none' }, NO_PARTS);
      expect(reasons, f.raw).toContain('unmatched-item');
    }
  });
});
