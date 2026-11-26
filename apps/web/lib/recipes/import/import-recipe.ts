// The import, without the database: fetch a page, read the recipe, and map it
// to editor values. The server action adds the duplicate check and sends the
// result to the form. Network access is injected, so this is tested with a
// mocked fetch and resolver.

import {
  detectPartialRecipe,
  extractRecipeFromHtml,
  readerView,
  fetchRecipePage,
  findRecipeImageUrl,
  type FetchDeps,
} from '@beryl/core';
import { defaultDeps } from './node-deps';
import {
  describeFetchFailure,
  NO_RECIPE_MESSAGE,
  PAYWALLED_MESSAGE,
  PAYWALLED_REASON,
} from './messages';
import { prefillValues, sourceUrlVariants } from './prefill';
import type { RecipeFormValues } from '../validate';

export type ImportOutcome =
  | {
      readonly ok: true;
      readonly values: RecipeFormValues;
      readonly warnings: string[];
      /** True when the page looks paywalled or preview-only, so the recipe may be incomplete. */
      readonly partial: boolean;
      /** The site's host name, for the notice. */
      readonly host: string;
      /** Addresses to look up in saved recipes, to warn about a repeat. */
      readonly lookupUrls: string[];
      /**
       * The address of the page's picture, as text. It is for the server to
       * fetch when the recipe is saved. Nothing opens it in the browser.
       */
      readonly imageUrl: string | null;
      /**
       * The reader view of the page: minimal Markdown with no scripts, styles,
       * or media. It is kept as the recipe's source data when the recipe is saved.
       */
      readonly source: string;
    }
  | {
      readonly ok: false;
      readonly message: string;
      /** A short code for the needs-attention list: the failure kind, "no-recipe", or "paywalled". */
      readonly reason: string;
      /** True when the page loaded but had no recipe data, including a paywalled page. */
      readonly noRecipe: boolean;
    };

/** The reader view of a page. A failure gives no source, and never blocks the import. */
function sourceOf(html: string, pageUrl: string): string {
  try {
    return readerView(html, pageUrl).markdown;
  } catch {
    console.error('reader view failed');
    return '';
  }
}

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
  const reading = detectPartialRecipe(fetched.html, recipe);
  if (recipe === null) {
    return reading.partial
      ? { ok: false, message: PAYWALLED_MESSAGE, reason: PAYWALLED_REASON, noRecipe: true }
      : { ok: false, message: NO_RECIPE_MESSAGE, reason: 'no-recipe', noRecipe: true };
  }

  return {
    ok: true,
    values: prefillValues(recipe),
    warnings: recipe.warnings,
    partial: reading.partial,
    host: new URL(fetched.finalUrl).hostname.replace(/^www\./, ''),
    lookupUrls: sourceUrlVariants([typedUrl, fetched.finalUrl, recipe.sourceUrl]),
    imageUrl: findRecipeImageUrl(fetched.html, fetched.finalUrl),
    source: sourceOf(fetched.html, fetched.finalUrl),
  };
}
