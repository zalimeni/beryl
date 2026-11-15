import { PageSkeleton, SkeletonCards } from '../../components/ui/skeleton';

// The fallback for any signed-in page without a loading state of its own.
export default function Loading() {
  return (
    <PageSkeleton>
      <SkeletonCards count={2} />
    </PageSkeleton>
  );
}
