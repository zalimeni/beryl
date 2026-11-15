import Link from 'next/link';
import { getViewer } from '../../../../lib/auth/session';
import { barActionFor } from '../../../../lib/nav/bar-actions';

/**
 * The top-right slot of the app bar: the current page's one primary action.
 *
 * A catch-all matches every path, so the slot is drawn again on each
 * navigation and never keeps the last page's action. `lib/nav/bar-actions.ts`
 * says which pages have an action and for which roles. `getViewer` is cached
 * for the request, so this adds no query. It is a convenience: the page checks
 * its own roles and row-level security enforces access.
 */
export default async function ActionSlot({ params }: { params: Promise<{ path: string[] }> }) {
  const [{ path }, viewer] = await Promise.all([params, getViewer()]);
  const action = barActionFor(path, viewer.kind === 'member' ? viewer.role : undefined);
  if (!action) return null;
  return (
    <Link href={action.href} className="btn btn-primary btn-bar">
      {action.label}
    </Link>
  );
}
