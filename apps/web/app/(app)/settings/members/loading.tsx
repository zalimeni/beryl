import { PageSkeleton, SkeletonCards } from '../../../../components/ui/skeleton';

export default function Loading() {
  return (
    <PageSkeleton title="Members" back>
      <SkeletonCards count={3} lines={2} />
    </PageSkeleton>
  );
}
