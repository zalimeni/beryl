import { parseStarterCatalogSql } from './starter-catalog-sql';
import type { StarterIngredient } from './starter-catalog';

/**
 * The catalog file the eval reads: a JSON array of { name, aliases }, one
 * per ingredient. Pass the starter catalog migration first, then each
 * migration that grows it, in order.
 */
export function renderCatalogJson(...migrations: readonly string[]): string {
  const catalog = migrations.reduce<StarterIngredient[]>(
    (base, sql) => parseStarterCatalogSql(sql, base),
    [],
  );
  const entries = catalog.map(({ name, aliases }) => ({ name, aliases }));
  return `${JSON.stringify(entries, null, 2)}\n`;
}
