// Turn typed ingredient text into rows for `save_recipe`. Pure.
//
// A flagged line is still a row. Flags never stop a save: they only set
// `needs_review` so a person can look later.

import { withOverrides, type BuyAsKind, type LineOverride } from './buy-as-overrides';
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

/** A row for `save_recipe`. `buyAs` is the line's optional buy-as override (#304). */
export type RecipeRowInput = RecipeIngredientRow & { buyAs?: BuyAsKind | null };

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
export function buildIngredientRows(text: string, index: CatalogIndex): RecipeIngredientRow[];
/**
 * With `overrides` (the editor only), every row also carries `buyAs`: its
 * kind, or null. Without it the key is left off, and `save_recipe` keeps the
 * override that the line had, so an import or a line removal never clears it.
 */
export function buildIngredientRows(
  text: string,
  index: CatalogIndex,
  overrides: readonly LineOverride[],
): RecipeRowInput[];
export function buildIngredientRows(
  text: string,
  index: CatalogIndex,
  overrides?: readonly LineOverride[],
): RecipeRowInput[] {
  const parsed = parseIngredientBlock(text);
  const matches = parsed.map((line) =>
    line.item === null ? { id: null, method: 'none' as const } : matchLineItem(line.item, index),
  );
  const rows = toRecipeIngredientRows(parsed, matches);
  return overrides === undefined ? rows : withOverrides(rows, overrides);
}

/** Count the flagged rows. */
export function countFlagged(rows: readonly RecipeIngredientRow[]): number {
  return rows.filter((row) => row.needs_review).length;
}
