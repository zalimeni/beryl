// What the Import page reads from its address. Pure.
//
// `/import?url=<address>` fills the link field, so a share-sheet Shortcut can
// hand a recipe link to the page. It only fills the field. Nothing is fetched
// until the person presses the button, because a fetch reads a page from the
// server on the person's behalf. A crafted link must not be able to start one
// for a signed-in browser. So this file reads and checks the address, and it
// does not import the code that fetches.

import { parseRecipeLimit } from '../attention/paging';
import { readTypedUrl, validateImportUrl } from '@beryl/core';

export type SearchParamsInput = Record<string, string | string[] | undefined>;

/** The first value of a query parameter, or undefined. */
export function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * The address to put in the link field, or "" to leave the field empty.
 * It must pass the same check the import itself uses (https, no credentials,
 * a real host, and so on). Anything else is ignored without a message, so a
 * bad or hostile value shows an empty field and nothing else. The returned
 * address is the cleaned form the import would fetch: `http` becomes `https`
 * and any `#fragment` is dropped.
 */
export function readPrefillUrl(raw: string | string[] | undefined): string {
  const typed = readTypedUrl(firstParam(raw));
  if (typed === '') return '';
  const check = validateImportUrl(typed);
  return check.ok ? check.url.href : '';
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ImportParams {
  /** A checked address for the link field, or "". */
  prefillUrl: string;
  /** A recipe to show first in the "To fix" list, or null. */
  pinnedRecipeId: string | null;
  /** The one recipe the "To fix" list is limited to, or null for every recipe. */
  onlyRecipeId: string | null;
  /** How many recipes the "To fix" list shows. */
  limit: number;
}

/** Read and check every parameter the Import page uses. */
export function readImportParams(params: SearchParamsInput): ImportParams {
  const recipe = firstParam(params.recipe);
  const only = firstParam(params.only);
  return {
    prefillUrl: readPrefillUrl(params.url),
    pinnedRecipeId: recipe !== undefined && UUID.test(recipe) ? recipe : null,
    onlyRecipeId: only !== undefined && UUID.test(only) ? only : null,
    limit: parseRecipeLimit(params.limit),
  };
}
