import { PageSkeleton, SkeletonCard, SkeletonLine } from '../../../../components/ui/skeleton';

// One recipe: the band with its back link and Edit action, then the facts,
// the ingredients card, and the steps.
export default function Loading() {
  return (
    <PageSkeleton back action>
      <SkeletonLine short />
      <SkeletonCard lines={3} />
      <SkeletonCard lines={5} />
      <SkeletonCard lines={4} />
    </PageSkeleton>
  );
}
