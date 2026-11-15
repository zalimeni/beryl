// The import, without the database: fetch a page, read the recipe, and map it
// to editor values. The server action adds the duplicate check and sends the
// result to the form. Network access is injected, so this is tested with a
// mocked fetch and resolver.

import { extractRecipeFromHtml } from '@beryl/core';
import { defaultDeps, fetchRecipePage, type FetchDeps } from './fetch-page';
import { describeFetchFailure, NO_RECIPE_MESSAGE } from './messages';
import { prefillValues, sourceUrlVariants } from './prefill';
import type { RecipeFormValues } from '../validate';

export type ImportOutcome =
  | {
      readonly ok: true;
      readonly values: RecipeFormValues;
      readonly warnings: string[];
      /** The site's host name, for the notice. */
      readonly host: string;
      /** Addresses to look up in saved recipes, to warn about a repeat. */
      readonly lookupUrls: string[];
    }
  | {
      readonly ok: false;
      readonly message: string;
      /** A short code for the needs-attention list: the failure kind, or "no-recipe". */
      readonly reason: string;
      /** True when the page loaded but had no recipe data. */
      readonly noRecipe: boolean;
    };

/** Fetch and read a recipe page. Nothing is saved. Never throws. */
export async function importRecipe(
  typedUrl: string,
  deps: FetchDeps = defaultDeps,
): Promise<ImportOutcome> {
  const fetched = await fetchRecipePage(typedUrl, deps);
  if (!fetched.ok) {
    const { failure } = fetched;
    return {
      ok: false,
      message: describeFetchFailure(failure),
      reason:
        failure.kind === 'http-error'
          ? `http-${failure.status}`
          : failure.kind === 'invalid-url'
            ? `invalid-url-${failure.detail}`
            : failure.kind,
      noRecipe: false,
    };
  }

  // The page text stays here. Only the extracted fields go on.
  const recipe = extractRecipeFromHtml(fetched.html, fetched.finalUrl);
  if (recipe === null)
    return { ok: false, message: NO_RECIPE_MESSAGE, reason: 'no-recipe', noRecipe: true };

  return {
    ok: true,
    values: prefillValues(recipe),
    warnings: recipe.warnings,
    host: new URL(fetched.finalUrl).hostname.replace(/^www\./, ''),
    lookupUrls: sourceUrlVariants([typedUrl, fetched.finalUrl, recipe.sourceUrl]),
  };
}
