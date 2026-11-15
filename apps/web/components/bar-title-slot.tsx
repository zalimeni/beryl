import { getViewer } from '../lib/auth/session';
import { barTitleFor, resolveBarTitle } from '../lib/nav/bar-title';
import { getRecipe } from '../lib/recipes/queries';
import { BarTitle } from './bar-title';

/**
 * The current page's title, drawn in the app bar. `path` is the path split on
 * `/`, and it is empty for the home page. `lib/nav/bar-title.ts` says which
 * pages have a title and whether it is the page's `h1`.
 *
 * A title needs no data, so it is drawn at once. The one exception is the
 * heading of a recipe page: it is an `h1` only if the recipe exists and the
 * viewer can see it, because the not-found page brings its own `h1`. That
 * check is `getRecipe` and `getViewer`, the cached lookups the page makes
 * too, so it adds no query. Not found is a normal answer, not an error.
 */
export async function BarTitleSlot({ path }: { path: readonly string[] }) {
  const title = barTitleFor(path);
  if (!title) return null;
  // Only the heading of a recipe page needs the viewer and the recipe.
  const viewer = title.heading && title.recipeId !== null ? await getViewer() : null;
  const shown = await resolveBarTitle(
    title,
    viewer?.kind === 'member' ? viewer.role : undefined,
    async (id) => (await getRecipe(id)) !== null,
  );
  return <BarTitle title={shown} />;
}
