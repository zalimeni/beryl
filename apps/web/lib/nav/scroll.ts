// Which tab pages keep their scroll position (#533). Pure, so the rules are
// unit tested without a browser.

/**
 * The pages that come back where they were left: the tab pages and their sub
 * tabs. The plan is not one, because it scrolls to today itself. A form page
 * is not one, because it opens at the top.
 */
const KEPT = new Set(['/recipes', '/groceries', '/groceries/pantry', '/settings']);

/** The key to keep a position under, or null when the page keeps none. */
export function scrollKey(pathname: string, search: string): string | null {
  return KEPT.has(pathname) ? `${pathname}${search}` : null;
}

/** Where to scroll a page that is shown again, or null to leave it alone. */
export function scrollTarget(
  positions: ReadonlyMap<string, number>,
  { pathname, search, hash }: { pathname: string; search: string; hash: string },
): number | null {
  // A link to a place on the page keeps its own scroll.
  if (hash !== '') return null;
  const key = scrollKey(pathname, search);
  const y = key === null ? undefined : positions.get(key);
  return y === undefined || y <= 0 ? null : y;
}
