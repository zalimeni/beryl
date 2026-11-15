import { PageSkeleton, SkeletonCards } from '../../../../components/ui/skeleton';

export default function Loading() {
  return (
    <PageSkeleton title="Preferences" back>
      <SkeletonCards count={2} lines={3} />
    </PageSkeleton>
  );
}
