import Link from 'next/link';
import { getViewer } from '../lib/auth/session';
import { barActionFor, resolveBarAction } from '../lib/nav/bar-actions';
import { getRecipe } from '../lib/recipes/queries';

/**
 * The current page's one primary action, drawn in the top-right slot of the
 * app bar. `path` is the path split on `/`, and it is empty for the home page.
 * `lib/nav/bar-actions.ts` says which pages have an action and for which
 * roles. `getViewer` is cached for the request, so this adds no query. It is
 * a convenience: the page checks its own roles and row-level security
 * enforces access.
 *
 * An action for a recipe shows only when that recipe exists and the viewer
 * can see it. The check is `getRecipe`, the cached lookup the recipe page
 * makes too, so the normal path adds no query. Not found is a normal answer
 * here and draws no action. It never becomes an error.
 */
export async function BarActionSlot({ path }: { path: readonly string[] }) {
  const viewer = await getViewer();
  const rule = barActionFor(path, viewer.kind === 'member' ? viewer.role : undefined);
  const action = await resolveBarAction(rule, async (id) => (await getRecipe(id)) !== null);
  if (!action) return null;
  return (
    <Link href={action.href} className="btn btn-primary btn-bar">
      {action.label}
    </Link>
  );
}
