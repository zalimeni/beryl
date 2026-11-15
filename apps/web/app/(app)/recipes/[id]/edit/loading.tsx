import { PageSkeleton, SkeletonForm } from '../../../../../components/ui/skeleton';

export default function Loading() {
  return (
    <PageSkeleton title="Edit recipe" back>
      <SkeletonForm fields={4} tall={2} />
    </PageSkeleton>
  );
}
