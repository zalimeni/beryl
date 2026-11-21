// Where the old addresses go now that Import replaces the Needs attention
// tab. Pure, so the targets and the query handling are unit tested.

import { nextRecipeLimit } from '../attention/paging';

/** The id of the "To fix" section on the Import page. */
export const TO_FIX_ID = 'to-fix';

/** The id of the "New ingredients" section on the Import page. */
export const NEW_INGREDIENTS_ID = 'new-ingredients';

type Params = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function withQuery(path: string, query: URLSearchParams, hash?: string): string {
  const text = query.toString();
  return `${path}${text === '' ? '' : `?${text}`}${hash ? `#${hash}` : ''}`;
}

/**
 * `/recipes/import` is now `/import`. A `url` value is kept, so a link or a
 * Shortcut made for the old address still fills the field. The value is passed
 * on as given. The Import page checks it.
 */
export function recipesImportTarget(params: Params): string {
  const query = new URLSearchParams();
  const url = first(params.url);
  if (url !== undefined && url !== '') query.set('url', url);
  return withQuery('/import', query);
}

/**
 * `/attention` is now the "To fix" section of `/import`. The `recipe` value
 * (which pins one recipe first) and the `limit` value (how many recipes show)
 * are kept, so links from recipe pages and "Show more" still work. The Import
 * page checks both.
 */
export function attentionTarget(params: Params): string {
  const query = new URLSearchParams();
  const recipe = first(params.recipe);
  if (recipe !== undefined && recipe !== '') query.set('recipe', recipe);
  const limit = first(params.limit);
  if (limit !== undefined && limit !== '') query.set('limit', limit);
  return withQuery('/import', query, TO_FIX_ID);
}

/** The address of the "To fix" section, for links within the app. */
export function toFixHref(options: { recipe?: string | null; limit?: number } = {}): string {
  const query = new URLSearchParams();
  if (options.recipe) query.set('recipe', options.recipe);
  if (options.limit !== undefined) query.set('limit', String(options.limit));
  return withQuery('/import', query, TO_FIX_ID);
}

/** One recipe's flagged lines in the "To fix" list, which pins that recipe first. */
export function recipeFixHref(recipeId: string): string {
  return withQuery('/import', new URLSearchParams({ recipe: recipeId }), `recipe-${recipeId}`);
}

/** The "New ingredients" section of the Import page, where a new wording is matched. */
export function newIngredientsHref(): string {
  return `/import#${NEW_INGREDIENTS_ID}`;
}

/** The "Show more recipes" link: the next page size, keeping the pinned recipe. */
export function showMoreHref(limit: number, recipe: string | null): string {
  return toFixHref({ limit: nextRecipeLimit(limit), recipe });
}
