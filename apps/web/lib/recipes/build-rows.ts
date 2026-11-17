// Turn typed ingredient text into rows for `save_recipe`. Pure.
//
// A flagged line is still a row. Flags never stop a save: they only set
// `needs_review` so a person can look later.

import {
  buildCatalogIndex,
  matchLineItem,
  parseIngredientBlock,
  toRecipeIngredientRows,
  type CatalogEntry,
  type CatalogIndex,
  type RecipeIngredientRow,
} from '@beryl/core';

export type { CatalogEntry, RecipeIngredientRow };

/** Build the lookup once per request, then reuse it for every line. */
export function buildIndex(catalog: readonly CatalogEntry[]): CatalogIndex {
  return buildCatalogIndex(catalog);
}

/**
 * Parse the text, match each item to the catalog, and build the rows.
 * `needs_review` is true when the parser was unsure, the amount could not be
 * stored, or no canonical ingredient matched (`unmatched-item`). A line that
 * names two catalog ingredients ("cumin and paprika") points at the first
 * and stays flagged as `multi-item`.
 */
export function buildIngredientRows(text: string, index: CatalogIndex): RecipeIngredientRow[] {
  const parsed = parseIngredientBlock(text);
  const matches = parsed.map((line) =>
    line.item === null ? { id: null, method: 'none' as const } : matchLineItem(line.item, index),
  );
  return toRecipeIngredientRows(parsed, matches);
}

/** Count the flagged rows. */
export function countFlagged(rows: readonly RecipeIngredientRow[]): number {
  return rows.filter((row) => row.needs_review).length;
}
