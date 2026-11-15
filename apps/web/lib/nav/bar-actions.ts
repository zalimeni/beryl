// The one primary action of each page, shown at the right of the app bar.
// Pure. This is the single list: a page that has an action has a line here,
// and a page with no line has an empty slot.
//
// Like every role check in the app, this only chooses what to show. The page
// checks its own roles, and row-level security enforces access. An action a
// role cannot use is not shown, so each rule carries the same roles as the
// page it leads to.

import type { MemberRole } from '../auth/access';
import { RECIPE_EDITOR_ROLES } from '../recipes/access';

export interface BarAction {
  label: string;
  href: string;
}

interface BarActionRule {
  /** The page's path. `:recipe` stands for one recipe id. */
  route: string;
  /** Who sees the action. */
  roles: readonly MemberRole[];
  label: string;
  /** Where the action goes. `:recipe` is filled in from the path. */
  href: string;
}

export const BAR_ACTIONS: readonly BarActionRule[] = [
  { route: '/recipes', roles: RECIPE_EDITOR_ROLES, label: 'Add recipe', href: '/recipes/new' },
  {
    route: '/recipes/:recipe',
    roles: RECIPE_EDITOR_ROLES,
    label: 'Edit',
    href: '/recipes/:recipe/edit',
  },
];

// A recipe id is a UUID. Fixed words such as `new` and `import` are not ids,
// so they never match `:recipe`.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const RECIPE_PARAM = ':recipe';

/** The recipe id when `route` matches `segments`, `null` for no match, `''` for a match with no id. */
function matchRoute(route: string, segments: readonly string[]): string | null {
  const parts = route.split('/').filter(Boolean);
  if (parts.length !== segments.length) return null;
  let recipe = '';
  for (const [index, part] of parts.entries()) {
    const segment = segments[index] as string;
    if (part === RECIPE_PARAM) {
      if (!UUID.test(segment)) return null;
      recipe = segment;
    } else if (part !== segment) {
      return null;
    }
  }
  return recipe;
}

/**
 * The action for the page at `segments` (the path split on `/`), or `null`
 * when the page has none or `role` may not use it. A viewer with no role sees
 * no action.
 */
export function barActionFor(
  segments: readonly string[],
  role: MemberRole | undefined,
): BarAction | null {
  if (role === undefined) return null;
  for (const rule of BAR_ACTIONS) {
    const recipe = matchRoute(rule.route, segments);
    if (recipe === null || !rule.roles.includes(role)) continue;
    return { label: rule.label, href: rule.href.replace(RECIPE_PARAM, recipe) };
  }
  return null;
}
