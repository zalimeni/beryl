import { PageSkeleton, SkeletonRows } from '../../../components/ui/skeleton';

export default function Loading() {
  return (
    <PageSkeleton>
      <SkeletonRows count={5} />
    </PageSkeleton>
  );
}
