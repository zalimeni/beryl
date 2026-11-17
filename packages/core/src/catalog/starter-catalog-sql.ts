// Render the starter catalog as a migration, and read it back. Pure.
//
// `cli.ts` writes the migration from `STARTER_CATALOG`. Tests read the
// migration back with `parseStarterCatalogSql`, so the file on disk, not
// the TypeScript list, is what they check.

import type { FoodGroup, ShelfLifeClass, StarterIngredient } from './starter-catalog';

/** Where the migration lives, relative to the repository root. */
export const STARTER_CATALOG_MIGRATION =
  'supabase/migrations/20261116170000_starter_ingredient_catalog.sql';

/**
 * Migrations that add to the starter catalog, in order, relative to the
 * repository root. Each uses the starter catalog's layout.
 */
export const CATALOG_GROWTH_MIGRATIONS: readonly string[] = [
  'supabase/migrations/20261117020000_grow_starter_catalog.sql',
];

const HEADER = `-- Starter ingredient catalog: common ingredients and their other names.
--
-- GENERATED from packages/core/src/catalog/starter-catalog.ts by
-- \`pnpm --filter @beryl/core catalog:sql\`. Do not edit by hand. This
-- migration is frozen once merged: add new ingredients in a new migration.
--
-- Safe on a database that already has rows (the old seed, or ingredients a
-- person added):
-- - An ingredient whose name exists is skipped (on conflict (name)). An
--   existing row is never updated or deleted.
-- - An ingredient whose name is already some ingredient's alias is skipped,
--   so a person's alias keeps resolving where it did.
-- - An alias that exists is skipped (on conflict (alias)).
-- - An alias that equals an existing ingredient name is skipped, so a name
--   is never also an alias.
-- - An alias whose ingredient was skipped attaches to the existing row
--   with that name, if there is one.
--
-- No grants, policies, or functions change. Applying it twice is a no-op.
`;

/** A SQL string literal. */
function literal(text: string): string {
  return `'${text.replaceAll("'", "''")}'`;
}

function ingredientValues(entry: StarterIngredient): string {
  const grams = JSON.stringify(entry.gramsPerUnit ?? {});
  return `(${[entry.name, entry.foodGroup, entry.shelfLife, grams].map(literal).join(', ')})`;
}

/** The migration text for a catalog. */
export function renderStarterCatalogSql(catalog: readonly StarterIngredient[]): string {
  const ingredients = catalog.map((entry) => `    ${ingredientValues(entry)}`).join(',\n');
  const aliases = catalog
    .flatMap((entry) =>
      entry.aliases.map((alias) => `    (${literal(entry.name)}, ${literal(alias)})`),
    )
    .join(',\n');
  return `${HEADER}
insert into public.canonical_ingredients (name, food_group, shelf_life_class, grams_per_unit)
select v.name, v.food_group::public.food_group, v.shelf_life_class::public.shelf_life_class,
  v.grams_per_unit::jsonb
from (
  values
${ingredients}
) as v (name, food_group, shelf_life_class, grams_per_unit)
where not exists (
  select 1 from public.ingredient_aliases as ia where ia.alias = v.name
)
on conflict (name) do nothing;

insert into public.ingredient_aliases (canonical_ingredient_id, alias)
select ci.id, v.alias
from (
  values
${aliases}
) as v (canonical, alias)
join public.canonical_ingredients as ci on ci.name = v.canonical
where not exists (
  select 1 from public.canonical_ingredients as taken where taken.name = v.alias
)
on conflict (alias) do nothing;
`;
}

const STR = "'((?:[^']|'')*)'";
const INGREDIENT_ROW = new RegExp(`^ {4}\\(${STR}, ${STR}, ${STR}, ${STR}\\),?$`);
const ALIAS_ROW = new RegExp(`^ {4}\\(${STR}, ${STR}\\),?$`);

const unquote = (text: string): string => text.replaceAll("''", "'");

/**
 * Read the catalog back from the migration text. Throws when a row of
 * either list cannot be read, or an alias names an ingredient that neither
 * the migration nor `base` has. With `base` (the catalog from earlier
 * migrations) it returns the whole catalog after this migration: `base`
 * with any new aliases, then the ingredients this migration adds.
 */
export function parseStarterCatalogSql(
  sql: string,
  base: readonly StarterIngredient[] = [],
): StarterIngredient[] {
  const [, ingredientPart, aliasPart] = sql.split(/^insert into /m);
  if (ingredientPart === undefined || aliasPart === undefined) {
    throw new Error('expected two insert statements');
  }
  const entries = new Map<string, StarterIngredient & { aliases: string[] }>();
  const known = new Map<string, StarterIngredient & { aliases: string[] }>(
    base.map((entry) => [entry.name, { ...entry, aliases: [...entry.aliases] }]),
  );
  for (const line of valueLines(ingredientPart)) {
    const match = INGREDIENT_ROW.exec(line);
    if (match === null) throw new Error(`cannot read ingredient row: ${line}`);
    const [name, foodGroup, shelfLife, grams] = match.slice(1).map((s) => unquote(s ?? ''));
    const gramsPerUnit = JSON.parse(grams ?? '{}') as Record<string, number>;
    const entry: StarterIngredient & { aliases: string[] } = {
      name: name ?? '',
      foodGroup: foodGroup as FoodGroup,
      shelfLife: shelfLife as ShelfLifeClass,
      aliases: [],
    };
    if (Object.keys(gramsPerUnit).length > 0) entry.gramsPerUnit = gramsPerUnit;
    // Like `on conflict (name) do nothing`: a name in `base` is left as it is.
    if (!known.has(entry.name)) entries.set(entry.name, entry);
  }
  for (const line of valueLines(aliasPart)) {
    const match = ALIAS_ROW.exec(line);
    if (match === null) throw new Error(`cannot read alias row: ${line}`);
    const [canonical, alias] = match.slice(1).map((s) => unquote(s ?? ''));
    const entry = entries.get(canonical ?? '') ?? known.get(canonical ?? '');
    if (entry === undefined) throw new Error(`alias for an unknown ingredient: ${line}`);
    entry.aliases.push(alias ?? '');
  }
  return [...known.values(), ...entries.values()];
}

/** The lines between `values` and the closing `) as v`. */
function valueLines(statement: string): string[] {
  const lines = statement.split('\n');
  const start = lines.findIndex((line) => line.trim() === 'values');
  const end = lines.findIndex((line) => line.startsWith(') as v'));
  if (start < 0 || end < start) throw new Error('expected a values list');
  return lines.slice(start + 1, end);
}
