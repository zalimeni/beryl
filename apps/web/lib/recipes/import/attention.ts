// The needs-attention item for a failed import. Pure, so it is tested without
// a database. The server action records it, best effort.

import type { AttentionInput } from '../../attention/validate';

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
    summary: noRecipe
      ? 'Import found no recipe data on the page.'
      : 'Import from a web address did not finish.',
    detail: { url: safeAddress(typedUrl), reason },
  };
}
