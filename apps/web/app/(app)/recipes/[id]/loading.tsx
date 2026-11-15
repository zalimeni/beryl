import { PageSkeleton, SkeletonCard, SkeletonLine } from '../../../../components/ui/skeleton';

// One recipe: the back link and a title placeholder, then the facts, the
// ingredients card, and the steps.
export default function Loading() {
  return (
    <PageSkeleton titlePlaceholder back>
      <SkeletonLine short />
      <SkeletonCard lines={3} />
      <SkeletonCard lines={5} />
      <SkeletonCard lines={4} />
    </PageSkeleton>
  );
}
