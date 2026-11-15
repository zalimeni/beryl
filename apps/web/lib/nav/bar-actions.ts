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
import { matchRoute, RECIPE_PARAM } from './route-match';

export interface BarAction {
  label: string;
  href: string;
  /**
   * The recipe this action is for, when it is for one. The action makes sense
   * only if that recipe exists and the viewer can see it, so the slot checks
   * that (see `resolveBarAction`).
   */
  recipeId: string | null;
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
    return {
      label: rule.label,
      href: rule.href.replace(RECIPE_PARAM, recipe),
      recipeId: recipe === '' ? null : recipe,
    };
  }
  return null;
}

/**
 * Whether the recipe with this id exists and the viewer can see it. The slot
 * supplies it from the cached recipe lookup the page itself uses.
 */
export type RecipeExists = (recipeId: string) => Promise<boolean>;

/**
 * The action to draw: `action`, unless it is for a recipe that is missing.
 * A missing recipe shows the not-found page, so it gets no action. A lookup
 * that fails also draws nothing: the bar must not throw. The page runs the
 * same cached lookup and shows the error itself. An action that is not for a
 * recipe makes no lookup.
 */
export async function resolveBarAction(
  action: BarAction | null,
  recipeExists: RecipeExists,
): Promise<BarAction | null> {
  if (action === null || action.recipeId === null) return action;
  try {
    return (await recipeExists(action.recipeId)) ? action : null;
  } catch {
    return null;
  }
}
