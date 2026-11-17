import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderCatalogJson } from '../../catalog/json';
import {
  CATALOG_GROWTH_MIGRATIONS,
  STARTER_CATALOG_MIGRATION,
} from '../../catalog/starter-catalog-sql';
import { renderReport, type CatalogFileEntry } from './report';

const read = (path: string): string =>
  readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');

describe('docs/ingredient-parsing.md', () => {
  const doc = read('../../../../../docs/ingredient-parsing.md');
  const { tables } = renderReport();

  // The first three tables are the results. The by-shape table is for debugging only.
  it.each([0, 1, 2])('holds results table %i exactly as the eval script prints it', (index) => {
    expect(doc).toContain(tables[index]);
  });

  it('holds the flag rate table that `eval --catalog` prints for the starter catalog and its growth migrations', () => {
    const sqls = [STARTER_CATALOG_MIGRATION, ...CATALOG_GROWTH_MIGRATIONS].map((file) =>
      read(`../../../../../${file}`),
    );
    const catalog = JSON.parse(renderCatalogJson(...sqls)) as CatalogFileEntry[];
    const withCatalog = renderReport(undefined, catalog);
    expect(doc).toContain(withCatalog.tables.at(-1));
  });
});
