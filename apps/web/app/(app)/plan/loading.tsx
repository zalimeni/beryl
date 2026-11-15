import { PageSkeleton, SkeletonCard } from '../../../components/ui/skeleton';

export default function Loading() {
  return (
    <PageSkeleton title="Plan">
      <SkeletonCard />
    </PageSkeleton>
  );
}
