// Render the starter buy-as list as a migration, and read it back. Pure.
//
// `buy-as-cli.ts` writes the migration from `BUY_AS_STARTER`. Tests read the
// migration back with `parseBuyAsSql`, so the file on disk, not the
// TypeScript list, is what they check.

import type { BuyAs, BuyAsEntry } from './buy-as';

/** Where the migration lives, relative to the repository root. */
export const BUY_AS_MIGRATION = 'supabase/migrations/20261122013001_grocery_buy_as_starter.sql';

const HEADER = `-- Starter buy-as kinds for the catalog ingredients (#293).
--
-- GENERATED from packages/core/src/catalog/buy-as.ts by
-- \`pnpm --filter @beryl/core catalog:buy-as\`. Do not edit by hand. This
-- migration is frozen once merged: change kinds in a new migration.
--
-- Safe on a database that already has rows:
-- - It sets buy_as only where it is null, so a kind that a person set is
--   never changed.
-- - It updates only buy_as. No other column, row, grant, policy, or
--   function changes. A name that is not in the catalog is skipped.
-- - Rows of the food group \`other\` are not listed, so they stay null.
-- - Applying it twice is a no-op.
`;

/** A SQL string literal. */
function literal(text: string): string {
  return `'${text.replaceAll("'", "''")}'`;
}

/** The migration text for a list. */
export function renderBuyAsSql(entries: readonly BuyAsEntry[]): string {
  const rows = entries
    .map(([name, kind]) => `    (${literal(name)}, ${literal(kind)})`)
    .join(',\n');
  return `${HEADER}
update public.canonical_ingredients as ci
set buy_as = v.kind::public.grocery_buy_as
from (
  values
${rows}
) as v (name, kind)
where ci.name = v.name
  and ci.buy_as is null;
`;
}

const ROW = /^ {4}\('((?:[^']|'')*)', '((?:[^']|'')*)'\),?$/;

/** Read the list back from the migration text. Throws on a row it cannot read. */
export function parseBuyAsSql(sql: string): BuyAsEntry[] {
  const lines = sql.split('\n');
  const start = lines.findIndex((line) => line.trim() === 'values');
  const end = lines.findIndex((line) => line.startsWith(') as v'));
  if (start < 0 || end < start) throw new Error('expected a values list');
  return lines.slice(start + 1, end).map((line): BuyAsEntry => {
    const match = ROW.exec(line);
    if (match === null) throw new Error(`cannot read buy-as row: ${line}`);
    return [(match[1] ?? '').replaceAll("''", "'"), (match[2] ?? '') as BuyAs];
  });
}
