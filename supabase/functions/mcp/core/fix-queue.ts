// GENERATED from packages/core/src/connector/fix-queue.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// The output of `get_fix_queue`. Pure. Ids, numbers, unit keys, and flag
// codes sit at the top level of each line. Every stored text (the line, its
// note, the recipe title, ingredient names) sits inside `untrusted`, cleaned
// and capped, so the assistant reads it as data (docs/connector-threats.md).

import { likelyMatches, type PillEntry } from './likely-matches.ts';
import { parseIngredientLine } from './parse.ts';
import { buildFixContext, UNIT_KEYS } from './fix.ts';
import { cleanUntrusted } from './untrusted.ts';

export const QUEUE_LIMITS = {
  /** Lines per call, by default and at most. */
  max: 50,
  lineChars: 300,
  noteChars: 300,
  titleChars: 120,
  nameChars: 100,
  /** Candidate catalog matches per line. */
  candidates: 5,
  /** Catalog entries read to find candidates. */
  catalog: 2000,
} as const;

type Row = Record<string, unknown>;
const asRow = (value: unknown): Row =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Row) : {};
const str = (row: Row, key: string): string | null =>
  typeof row[key] === 'string' ? (row[key] as string) : null;
const num = (row: Row, key: string): number | null =>
  typeof row[key] === 'number' && Number.isFinite(row[key]) ? (row[key] as number) : null;

/** A catalog entry as read from `canonical_ingredients` with its aliases. */
export interface CatalogRow extends PillEntry {
  id: string;
}

/** The catalog rows, read defensively from the database's answer. */
export function readCatalog(rows: readonly unknown[]): CatalogRow[] {
  const out: CatalogRow[] = [];
  for (const raw of rows) {
    const row = asRow(raw);
    const id = str(row, 'id');
    const name = str(row, 'name');
    if (id === null || name === null) continue;
    const aliases = Array.isArray(row['ingredient_aliases'])
      ? row['ingredient_aliases']
          .map((alias) => str(asRow(alias), 'alias'))
          .filter((alias): alias is string => alias !== null)
      : [];
    out.push({ id, name, aliases });
  }
  return out;
}

/** One shaped line of the queue. */
export function shapeQueueLine(
  raw: unknown,
  titles: ReadonlyMap<string, string>,
  catalog: readonly CatalogRow[],
): object | null {
  const row = asRow(raw);
  const id = str(row, 'id');
  const recipeId = str(row, 'recipe_id');
  const text = str(row, 'original_text');
  if (id === null || recipeId === null || text === null) return null;
  const canonicalId = str(row, 'canonical_ingredient_id');
  const current = catalog.find((entry) => entry.id === canonicalId)?.name ?? null;
  const unit = str(row, 'unit');
  const wording = parseIngredientLine(text).item;
  const names = likelyMatches(text, wording, catalog, current, QUEUE_LIMITS.candidates);
  const candidates = names.flatMap((name) => {
    const entry = catalog.find((e) => e.name === name);
    const clean = cleanUntrusted(name, QUEUE_LIMITS.nameChars);
    return entry && clean ? [{ id: entry.id, untrusted: { name: clean } }] : [];
  });
  return {
    line_id: id,
    recipe_id: recipeId,
    position: num(row, 'position'),
    quantity: num(row, 'quantity'),
    quantity_max: num(row, 'quantity_max'),
    unit: unit !== null && UNIT_KEYS.includes(unit) ? unit : null,
    ingredient_id: canonicalId,
    flags: buildFixContext({ original_text: text, canonical_ingredient_id: canonicalId })
      .flag_reasons,
    candidates,
    untrusted: {
      recipe_title: cleanUntrusted(titles.get(recipeId), QUEUE_LIMITS.titleChars),
      original_text: cleanUntrusted(text, QUEUE_LIMITS.lineChars),
      note: cleanUntrusted(str(row, 'note'), QUEUE_LIMITS.noteChars),
      ingredient: cleanUntrusted(current, QUEUE_LIMITS.nameChars),
    },
  };
}
