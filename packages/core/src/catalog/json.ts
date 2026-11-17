import { parseStarterCatalogSql } from './starter-catalog-sql';

/** The catalog file the eval reads: a JSON array of { name, aliases }, one per ingredient. */
export function renderCatalogJson(sql: string): string {
  const entries = parseStarterCatalogSql(sql).map(({ name, aliases }) => ({ name, aliases }));
  return `${JSON.stringify(entries, null, 2)}\n`;
}
