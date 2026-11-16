// The one primary action of each page, shown at the right of the app bar,
// and the one secondary action a page may show beside it. Pure. This is the
// single list: a page that has an action has a line here, and a page with no
// line has an empty slot. A secondary action never stands alone: it belongs
// to a rule that has a primary action.
//
// Like every role check in the app, this only chooses what to show. The page
// checks its own roles, and row-level security enforces access. An action a
// role cannot use is not shown, so each rule carries the same roles as the
// page it leads to.

import type { MemberRole } from '../auth/access';
import { RECIPE_EDITOR_ROLES } from '../recipes/access';
import { matchRoute, RECIPE_PARAM, type RecipeExists } from './route-match';
import { TAB_ROLES } from './tabs';

/** The pictures a secondary action can show. On a phone it is the picture alone. */
export type BarActionIcon = 'import';

/**
 * A second, quieter action beside the primary one. It is a shortcut to a page
 * that has its own way in, such as a tab. On a phone it is an icon button
 * with `label` as its accessible name. On a wide screen the label shows too.
 */
export interface BarSecondaryAction {
  label: string;
  href: string;
  icon: BarActionIcon;
}

export interface BarAction {
  label: string;
  href: string;
  /** The secondary action to draw before this one, or `null`. */
  secondary: BarSecondaryAction | null;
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
  /**
   * At most one secondary action. It has its own roles, the same as the page
   * it leads to, and it shows only to a role that also sees the primary one.
   */
  secondary?: BarSecondaryAction & { roles: readonly MemberRole[] };
}

export const BAR_ACTIONS: readonly BarActionRule[] = [
  {
    route: '/recipes',
    roles: RECIPE_EDITOR_ROLES,
    label: 'Add recipe',
    href: '/recipes/new',
    // A shortcut to the Import tab, beside the other way to add a recipe.
    secondary: {
      roles: TAB_ROLES.import,
      label: 'Import from web',
      href: '/import',
      icon: 'import',
    },
  },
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
    const second = rule.secondary;
    return {
      label: rule.label,
      href: rule.href.replace(RECIPE_PARAM, recipe),
      secondary:
        second && second.roles.includes(role)
          ? {
              label: second.label,
              href: second.href.replace(RECIPE_PARAM, recipe),
              icon: second.icon,
            }
          : null,
      recipeId: recipe === '' ? null : recipe,
    };
  }
  return null;
}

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
