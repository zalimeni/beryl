import { PageSkeleton, SkeletonRows } from '../../../components/ui/skeleton';

export default function Loading() {
  return (
    <PageSkeleton title="Settings">
      <SkeletonRows count={5} />
    </PageSkeleton>
  );
}
