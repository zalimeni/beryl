// Render the starter catalog as two read-only tables, for the reset (#397).
// Pure.
//
// The household's catalog starts as the result of four frozen migrations:
// the starter catalog, its growth, the starter buy-as kinds, and the orange
// pepper aliases. A reset that restores "the starter list" needs that list
// inside the database, so `starter-tables-cli.ts` writes it into a new migration as the
// tables `starter_catalog` and `starter_aliases`. This module merges the
// frozen files the same way Postgres did and renders the tables. A db test
// compares the tables with a fresh database, so the two cannot drift.

import { parseBuyAsSql } from './buy-as-sql';
import type { BuyAs } from './buy-as';
import { parseStarterCatalogSql } from './starter-catalog-sql';
import type { StarterIngredient } from './starter-catalog';

/** Where the migration lives, relative to the repository root. */
export const STARTER_TABLES_MIGRATION = 'supabase/migrations/20261129202000_starter_catalog.sql';

/** Migrations that only add aliases, in the layout `(ingredient, alias)`. */
export const CATALOG_ALIAS_MIGRATIONS: readonly string[] = [
  'supabase/migrations/20261129140000_orange_pepper_aliases.sql',
];

export interface StarterRow extends StarterIngredient {
  /** The starter buy-as kind. Null when the starter list gives none. */
  buyAs: BuyAs | null;
}

const ALIAS_ROW = /^ {4}\('((?:[^']|'')*)', '((?:[^']|'')*)'\),?$/;
const unquote = (text: string): string => text.replaceAll("''", "'");

/** The `(ingredient, alias)` rows of an alias-only migration. */
export function parseAliasOnlySql(sql: string): [name: string, alias: string][] {
  return sql.split('\n').flatMap((line) => {
    const match = ALIAS_ROW.exec(line);
    return match === null ? [] : [[unquote(match[1] ?? ''), unquote(match[2] ?? '')]];
  });
}

/**
 * The starter list as a fresh database holds it. `starterSql` is the starter
 * catalog migration, `growthSql` the growth migrations in order, `aliasSql`
 * the alias-only ones, and `buyAsSql` the starter buy-as migration. Applies
 * the same skips as the migrations: an alias that is also a name, or that
 * already belongs to an ingredient, is left out.
 */
export function mergeStarterList(
  starterSql: string,
  growthSql: readonly string[],
  aliasSql: readonly string[],
  buyAsSql: string,
): StarterRow[] {
  let catalog = parseStarterCatalogSql(starterSql);
  for (const sql of growthSql) catalog = parseStarterCatalogSql(sql, catalog);
  const extra = aliasSql.flatMap(parseAliasOnlySql);
  const names = new Set(catalog.map((entry) => entry.name));
  const kinds = new Map(parseBuyAsSql(buyAsSql));
  const taken = new Set<string>();
  const rows = catalog.map((entry): StarterRow => {
    const own = [...entry.aliases, ...extra.filter(([n]) => n === entry.name).map(([, a]) => a)];
    const aliases = own.filter((alias) => {
      if (names.has(alias) || taken.has(alias)) return false;
      taken.add(alias);
      return true;
    });
    return { ...entry, aliases, buyAs: kinds.get(entry.name) ?? null };
  });
  const unknown = extra.filter(([n]) => !names.has(n));
  if (unknown.length > 0) throw new Error(`alias for an unknown ingredient: ${unknown[0]?.[0]}`);
  return rows;
}

/** A SQL string literal. */
function literal(text: string): string {
  return `'${text.replaceAll("'", "''")}'`;
}

/**
 * The migration text for a starter list: `headSql` (`starter-tables.sql`, the
 * header, tables, and lock-down), the generated rows, then `resetFunctionSql`
 * (`reset-function.sql`). The two hand-written parts are SQL files, so the
 * migration is one file and the SQL stays out of the TypeScript strings.
 */
export function renderStarterTablesSql(
  rows: readonly StarterRow[],
  headSql: string,
  resetFunctionSql: string,
): string {
  const ingredients = rows
    .map((row) => {
      const grams = JSON.stringify(row.gramsPerUnit ?? {});
      const kind = row.buyAs === null ? 'null' : literal(row.buyAs);
      return `    (${[literal(row.name), literal(row.foodGroup), literal(row.shelfLife), literal(grams)].join(', ')}, ${kind})`;
    })
    .join(',\n');
  const aliases = rows
    .flatMap((row) => row.aliases.map((alias) => `    (${literal(row.name)}, ${literal(alias)})`))
    .join(',\n');
  return `${headSql}
insert into public.starter_catalog (name, food_group, shelf_life_class, grams_per_unit, buy_as)
select v.name, v.food_group::public.food_group, v.shelf_life_class::public.shelf_life_class,
  v.grams_per_unit::jsonb, v.buy_as::public.grocery_buy_as
from (
  values
${ingredients}
) as v (name, food_group, shelf_life_class, grams_per_unit, buy_as);

insert into public.starter_aliases (ingredient_name, alias)
select v.ingredient_name, v.alias
from (
  values
${aliases}
) as v (ingredient_name, alias);

${resetFunctionSql}`;
}
