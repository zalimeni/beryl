import { PageSkeleton, SkeletonCards } from '../../../../components/ui/skeleton';
import { RecipeTabs } from '../recipe-tabs';

// The To fix tab: the tabs (they need no data), then the list. The count fills
// in on the real page.
export default function Loading() {
  return (
    <PageSkeleton>
      <RecipeTabs current="to-fix" />
      <SkeletonCards count={2} lines={3} />
    </PageSkeleton>
  );
}
