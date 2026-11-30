// The title of each page, shown in the app bar after the logo. Pure. This is
// the single list: a page with no line has no title in the bar.
//
// A page with a fixed title, such as Recipes, shows it in the bar as the
// page's one `h1`, and the page content does not repeat it. A page whose
// title comes from data, such as one recipe, shows its section name in the
// bar as plain text, and the page keeps the full title as its `h1`. Every
// page has exactly one `h1` either way.
//
// Titles do not depend on the viewer's role. The page behind a title checks
// its own role, and a role that cannot open it is sent away.

import type { MemberRole } from '../auth/access';
import { matchRoute, type RecipeExists } from './route-match';

/** What the bar draws: the words, and whether they are the page's `h1`. */
export interface BarTitleText {
  text: string;
  /** True when the text is the page's `h1`. False for plain text. */
  heading: boolean;
}

export interface BarTitle extends BarTitleText {
  /**
   * The recipe whose page this is, when the title is a heading for a recipe
   * page. The heading shows only if that recipe exists (see `resolveBarTitle`).
   */
  recipeId: string | null;
}

interface BarTitleRule {
  /** The page's path. `:recipe` stands for one recipe id. */
  route: string;
  /** The words in the bar. */
  text: string;
  /**
   * True when the title is fixed, so the bar holds the page's `h1`. False when
   * the title comes from data, so the page keeps its `h1` and the bar shows
   * `text` as the section name.
   */
  heading: boolean;
  /** True when the heading belongs to a recipe, so a missing recipe has none. */
  forRecipe?: boolean;
}

export const BAR_TITLES: readonly BarTitleRule[] = [
  { route: '/plan', text: 'Plan', heading: true },
  { route: '/plan/add', text: 'Add a meal', heading: true },
  { route: '/recipes', text: 'Recipes', heading: true },
  { route: '/recipes/to-fix', text: 'Recipes', heading: true },
  { route: '/recipes/new', text: 'Add recipe', heading: true },
  { route: '/recipes/:recipe', text: 'Recipe', heading: false },
  { route: '/recipes/:recipe/edit', text: 'Edit recipe', heading: true, forRecipe: true },
  { route: '/groceries', text: 'Groceries', heading: true },
  { route: '/groceries/review', text: 'Review groceries', heading: true },
  { route: '/groceries/pantry', text: 'Pantry', heading: true },
  { route: '/import', text: 'Import', heading: true },
  { route: '/import/log', text: 'Import log', heading: true },
  { route: '/settings', text: 'Settings', heading: true },
  { route: '/settings/members', text: 'Members', heading: true },
  { route: '/settings/devices', text: 'Devices', heading: true },
  { route: '/settings/ingredients', text: 'Ingredients', heading: true },
  { route: '/settings/household', text: 'Household', heading: true },
  { route: '/settings/preferences', text: 'Preferences', heading: true },
  { route: '/settings/appearance', text: 'Appearance', heading: true },
  { route: '/settings/account', text: 'Account', heading: true },
  { route: '/settings/about', text: 'About Beryl', heading: true },
  { route: '/settings/feedback', text: 'Feedback', heading: true },
  { route: '/settings/connector', text: 'Connect Claude', heading: true },
];

/**
 * The bar title for the page at `segments` (the path split on `/`), or `null`
 * when the page has none, such as an old address that redirects.
 */
export function barTitleFor(segments: readonly string[]): BarTitle | null {
  for (const rule of BAR_TITLES) {
    const recipe = matchRoute(rule.route, segments);
    if (recipe === null) continue;
    return {
      text: rule.text,
      heading: rule.heading,
      recipeId: rule.forRecipe && recipe !== '' ? recipe : null,
    };
  }
  return null;
}

/**
 * What to draw for `title`. A heading for a recipe page stays a heading only
 * when the viewer is a member and the recipe exists. Otherwise the
 * page is the not-found page, or a redirect, and it brings its own `h1`, so
 * the bar shows the words as plain text and the page still has one `h1`. A
 * failed lookup keeps the heading, because the bar must not throw and the
 * error page (or the edit form) has no `h1` of its own where the bar holds
 * the fixed title. So "Edit recipe" stays the one `h1`.
 */
export async function resolveBarTitle(
  title: BarTitle,
  role: MemberRole | undefined,
  recipeExists: RecipeExists,
): Promise<BarTitleText> {
  const { text, heading, recipeId } = title;
  if (!heading || recipeId === null) return { text, heading };
  if (role === undefined) return { text, heading: false };
  try {
    return { text, heading: await recipeExists(recipeId) };
  } catch {
    return { text, heading: true };
  }
}
