// Which header link marks the current page. Pure.

export type CurrentState = 'page' | 'true';

/**
 * Pick the link for `pathname`. An exact match is `page`. When no link
 * matches exactly, the link whose path is the longest parent of `pathname`
 * is `true` (the current section, for example Recipes on a recipe page).
 * The home link "/" is never a parent. Returns the index into `hrefs`, or
 * null when no link is current.
 */
export function currentLink(
  pathname: string,
  hrefs: readonly string[],
): { index: number; state: CurrentState } | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const exact = hrefs.indexOf(path);
  if (exact !== -1) return { index: exact, state: 'page' };

  let best = -1;
  hrefs.forEach((href, index) => {
    if (href === '/' || !path.startsWith(`${href}/`)) return;
    if (best === -1 || href.length > (hrefs[best] as string).length) best = index;
  });
  return best === -1 ? null : { index: best, state: 'true' };
}
