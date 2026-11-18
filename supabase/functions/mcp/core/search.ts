// GENERATED from packages/core/src/recipes/search.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// Recipe search patterns, shared by the web app's recipe list and the
// connector. Pure. Both read `recipe_list.search_text` (title, source
// name, notes, and ingredient lines, lowercased) with one `ilike` per word.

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
 * Escape `%`, `_`, and `\` so typed text matches literally inside an
 * `ilike` pattern.
 */
export function escapeLikePattern(text: string): string {
  return text.replace(/[\\%_]/g, (char) => `\\${char}`);
}

/** The most words of a search that the list matches on. Later words are ignored. */
export const MAX_SEARCH_WORDS = 5;

/**
 * The `ilike` patterns for a search: one per word, split on white space,
 * at most MAX_SEARCH_WORDS. A recipe must match every pattern. Each word
 * is escaped, so `%` and `_` match literally.
 */
export function searchPatterns(q: string): string[] {
  return q
    .split(/\s+/)
    .filter((word) => word !== '')
    .slice(0, MAX_SEARCH_WORDS)
    .map((word) => `%${escapeLikePattern(word)}%`);
}
