import { PageSkeleton, SkeletonCards } from '../../../components/ui/skeleton';

export default function Loading() {
  return (
    <PageSkeleton>
      <SkeletonCards count={7} lines={1} />
    </PageSkeleton>
  );
}
