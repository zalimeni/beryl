// Where the old addresses go. The To fix list is a sub tab of Recipes, at
// `/recipes/to-fix`. It was a section of Import, and before that the Needs
// attention tab. Pure, so the targets and the query handling are unit tested.

import { nextRecipeLimit } from '../attention/paging';

/** The address of the To fix tab, the sub tab of Recipes. */
export const TO_FIX_PATH = '/recipes/to-fix';

/** The id of the "To fix" section on its page. Old links used it as an anchor. */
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
 * `/attention` is now the To fix tab of Recipes. The `recipe` value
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
  return withQuery(TO_FIX_PATH, query);
}

/** The address of the To fix tab, for links within the app. */
export function toFixHref(options: { recipe?: string | null; limit?: number } = {}): string {
  const query = new URLSearchParams();
  if (options.recipe) query.set('recipe', options.recipe);
  if (options.limit !== undefined) query.set('limit', String(options.limit));
  return withQuery(TO_FIX_PATH, query);
}

/** One recipe's flagged lines in the "To fix" list, which pins that recipe first. */
export function recipeFixHref(recipeId: string): string {
  return withQuery(TO_FIX_PATH, new URLSearchParams({ recipe: recipeId }), `recipe-${recipeId}`);
}

/** The query value that opens the Fix line sheet for one line of a recipe. */
export const FIX_PARAM = 'fix';

/** The query value that says which field of the sheet gets the focus. */
export const FOCUS_PARAM = 'focus';

/** The one field a link may ask the sheet to focus. */
export type FixFocus = 'ingredient';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * One line on its recipe page, with the Fix line sheet open for it. Links from
 * other pages, notifications, and the connector land on the line itself. With
 * `focus: 'ingredient'` the sheet puts the cursor in the ingredient field.
 */
export function fixLineHref(
  recipeId: string,
  lineId: string,
  options: { focus?: FixFocus | null } = {},
): string {
  const query = new URLSearchParams({ [FIX_PARAM]: lineId });
  if (options.focus) query.set(FOCUS_PARAM, options.focus);
  return withQuery(`/recipes/${recipeId}`, query, `line-${lineId}`);
}

/** What a recipe page reads from its address: the line to fix and the field to focus. */
export function readFixParams(params: Params): { lineId: string | null; focus: FixFocus | null } {
  const line = first(params[FIX_PARAM]);
  return {
    lineId: line !== undefined && UUID.test(line) ? line : null,
    focus: first(params[FOCUS_PARAM]) === 'ingredient' ? 'ingredient' : null,
  };
}

/**
 * Only one recipe's items in the To fix tab, with a "Show all" link back. The
 * value is checked by `readImportParams`.
 */
export function recipeOnlyHref(recipeId: string): string {
  return withQuery(TO_FIX_PATH, new URLSearchParams({ only: recipeId }));
}

/** The "New ingredients" section of the To fix tab, where a new wording is matched. */
export function newIngredientsHref(): string {
  return `${TO_FIX_PATH}#${NEW_INGREDIENTS_ID}`;
}

/** The "Show more recipes" link: the next page size, keeping the pinned recipe. */
export function showMoreHref(limit: number, recipe: string | null): string {
  return toFixHref({ limit: nextRecipeLimit(limit), recipe });
}
