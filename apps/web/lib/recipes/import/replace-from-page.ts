// "Replace" in the "already saved" panel of a link import. The page is read
// again on the server, so nothing the browser sent but the address and the
// recipe's id is trusted. Pure apart from the injected dependencies, so it is
// tested without a database or a network.

import type { CatalogIndex } from '@beryl/core';
import { buildIngredientRows, type RecipeIngredientRow } from '../build-rows';
import { parseRecipeForm, type RecipeInput } from '../validate';
import type { ImportOutcome } from './import-recipe';
import { mergeForReplace, wantsPicture, type ExistingRecipe } from './replace';

export const REPLACE_MESSAGES = {
  noLongerSaved: 'That recipe is no longer saved with this address. Read the page again.',
  partial: 'This page shows only part of the recipe, so it cannot replace yours.',
  unreadable: 'This page could not be read as a recipe, so yours was not changed.',
  failed: 'Something went wrong, so your recipe was not changed. Try again.',
} as const;

export interface ReplaceFromPageDeps {
  readPage(url: string): Promise<ImportOutcome>;
  findExisting(urls: readonly string[]): Promise<ExistingRecipe[]>;
  loadIndex(): Promise<CatalogIndex>;
  replace(
    id: string,
    input: RecipeInput,
    rows: readonly RecipeIngredientRow[],
  ): Promise<{ ok: true; value: string } | { ok: false; message: string }>;
  /** Add the page's picture, only when the recipe has none. Best effort. */
  attachPicture(recipeId: string, imageUrl: string): Promise<void>;
}

export type ReplaceFromPageResult =
  | {
      ok: true;
      id: string;
      /** The reader view of the page that replaced the recipe, for its source data. */
      source: string;
    }
  | { ok: false; message: string };

/**
 * Replace the saved recipe `recipeId` with what the page at `url` says now.
 * The recipe must still be saved with that page's address. Edited or not, the
 * person chose it. Notes, status, role, tags, courses, and an
 * existing picture are kept.
 */
export async function replaceFromPage(
  url: string,
  recipeId: string,
  deps: ReplaceFromPageDeps,
): Promise<ReplaceFromPageResult> {
  const page = await deps.readPage(url);
  if (!page.ok) return { ok: false, message: page.message };
  if (page.partial) return { ok: false, message: REPLACE_MESSAGES.partial };

  const existing = (await deps.findExisting(page.lookupUrls)).find((r) => r.id === recipeId);
  if (existing === undefined) return { ok: false, message: REPLACE_MESSAGES.noLongerSaved };

  const parsed = parseRecipeForm(page.values);
  if (!parsed.ok) return { ok: false, message: REPLACE_MESSAGES.unreadable };

  const rows = buildIngredientRows(parsed.data.ingredients, await deps.loadIndex());
  const saved = await deps.replace(existing.id, mergeForReplace(existing, parsed.data), rows);
  if (!saved.ok) return { ok: false, message: REPLACE_MESSAGES.failed };

  if (page.imageUrl !== null && wantsPicture(existing)) {
    try {
      await deps.attachPicture(existing.id, page.imageUrl);
    } catch {
      console.error('recipe image step failed');
    }
  }
  return { ok: true, id: existing.id, source: page.source };
}
