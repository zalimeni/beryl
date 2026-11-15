import { BarTitleSlot } from '../../../../components/bar-title-slot';

/**
 * The title in the app bar for the current page. Like the action slot, it is
 * a parallel route with a catch-all, so it is drawn again on every navigation
 * and never keeps the last page's title.
 */
export default async function TitleSlot({ params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  return <BarTitleSlot path={path} />;
}
