// Matching a page's path against a route pattern, for the app bar. Pure.
// The bar's action and title maps both use it.

/** In a route, this segment stands for one recipe id. */
export const RECIPE_PARAM = ':recipe';

// A recipe id is a UUID. Fixed words such as `new` and `import` are not ids,
// so they never match `:recipe`.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The recipe id when `route` matches `segments`, `null` for no match, and
 * `''` for a match with no id in it. `route` is a path such as `/recipes`, with
 * `:recipe` for one recipe id.
 */
export function matchRoute(route: string, segments: readonly string[]): string | null {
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

/** A path such as `/recipes/abc` as its segments. Empty parts are dropped. */
export function pathSegments(path: string): string[] {
  return path.split('/').filter(Boolean);
}

/**
 * Whether the recipe with this id exists and the viewer can see it. The app
 * bar slots supply it from the cached recipe lookup the page itself uses.
 */
export type RecipeExists = (recipeId: string) => Promise<boolean>;
