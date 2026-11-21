// The needs-attention item for a failed import. Pure, so it is tested without
// a database. The server action records it, best effort.

import type { AttentionInput } from '../../attention/validate';
import { PAYWALLED_REASON } from './messages';

/** The address with credentials and fragment removed, so no secret reaches the list. */
export function safeAddress(typed: string): string {
  try {
    const url = new URL(typed);
    url.username = '';
    url.password = '';
    url.hash = '';
    return url.href.slice(0, 500);
  } catch {
    // Not an address. It may still hold something pasted by mistake, so keep it short.
    return typed.slice(0, 100);
  }
}

/**
 * Whether a failed import is worth a To fix item. The person already saw the
 * error on the form, so only keep what they may need to come back to: a page
 * with no recipe data, or a site that answered with an error status. A
 * mistyped address, a timeout, or a blocked link adds nothing.
 */
export function shouldRecordImportFailure(reason: string, noRecipe: boolean): boolean {
  return noRecipe || reason.startsWith('http-');
}

/** Describe a failed import for the needs-attention list. Never includes page text. */
export function importFailedItem(
  typedUrl: string,
  reason: string,
  noRecipe: boolean,
): AttentionInput {
  return {
    kind: 'import_failed',
    summary:
      reason === PAYWALLED_REASON
        ? 'Import found a recipe behind a paywall.'
        : noRecipe
          ? 'Import found no recipe data on the page.'
          : 'Import from a web address did not finish.',
    detail: { url: safeAddress(typedUrl), reason },
  };
}

/** The `detail.reason` of an item that marks a recipe saved from a preview-only page. */
export const PARTIAL_DETAIL_REASON = 'preview-only';

/**
 * The To fix item for a recipe saved from a page that showed only a preview.
 * It links to the recipe, and the recipe page shows its flag while the item
 * is open. Never includes page text.
 */
export function partialRecipeItem(recipeId: string, sourceUrl: string | null): AttentionInput {
  return {
    kind: 'capture_incomplete',
    summary: 'Recipe may be incomplete: the site shows only a preview.',
    detail: {
      reason: PARTIAL_DETAIL_REASON,
      ...(sourceUrl ? { url: safeAddress(sourceUrl) } : {}),
    },
    recipeId,
  };
}
