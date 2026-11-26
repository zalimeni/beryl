// GENERATED from packages/core/src/recipes/search.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// Recipe search patterns, shared by the web app's recipe list and the
// connector. Pure. Both read `recipe_list.search_text` (title, source
// name, notes, and ingredient lines, lowercased) with one `ilike` per word.

/**
 * The one rule that hides a recipe with neither ingredients nor method
 * (#401) from the recipe list, search, the plan picker, and connector
 * search. It is a PostgREST `or` list on `recipe_list`: a recipe shows when
 * it has ingredients or has steps. Every reader of `recipe_list` that
 * lists recipes applies it. To fix reads the hidden ones.
 */
export const VISIBLE_RECIPES_OR = 'missing_ingredients.eq.false,missing_steps.eq.false';

/**
 * A tag as one element of a Postgres array literal, for a `contains`
 * filter. The query builder joins the elements into `{...}` without
 * quoting them, so a tag such as `null`, or one with a quote, a brace, or
 * a backslash, would be read wrongly. Quoting it, with `"` and `\`
 * escaped, makes it plain text.
 */
export function tagArrayElement(tag: string): string {
  return `"${tag.replace(/["\\]/g, (char) => `\\${char}`)}"`;
}

/**
 * Make typed text safe inside an `ilike` pattern. `%`, `_`, and `\` are
 * escaped so they match literally. `*` is removed: PostgREST turns every `*`
 * in a `like` or `ilike` value into `%` after it reads the value, even after
 * a backslash, so a literal `*` cannot be matched. Removing it means a typed
 * `*` never widens the search.
 */
export function escapeLikePattern(text: string): string {
  return text.replace(/\*/g, '').replace(/[\\%_]/g, (char) => `\\${char}`);
}

/** The most words of a search that the list matches on. Later words are ignored. */
export const MAX_SEARCH_WORDS = 5;

/**
 * The `ilike` patterns for a search: one per word, split on white space,
 * at most MAX_SEARCH_WORDS. A recipe must match every pattern. Each word
 * is escaped, so `%` and `_` match literally, and `*` is dropped. A word that
 * is only `*` is dropped, and the five-word limit counts it.
 */
export function searchPatterns(q: string): string[] {
  return q
    .split(/\s+/)
    .filter((word) => word !== '')
    .slice(0, MAX_SEARCH_WORDS)
    .map(escapeLikePattern)
    .filter((word) => word !== '')
    .map((word) => `%${word}%`);
}
