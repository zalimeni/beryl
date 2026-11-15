import { BarActionSlot } from '../../../../components/bar-action-slot';

/**
 * The top-right slot of the app bar: the current page's one primary action.
 *
 * A catch-all matches every path below the root, so the slot is drawn again
 * on each navigation and never keeps the last page's action. The root has its
 * own `page.tsx` beside this folder, because a catch-all does not match `/`.
 */
export default async function ActionSlot({ params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  return <BarActionSlot path={path} />;
}
