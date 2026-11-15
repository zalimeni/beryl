import { PageSkeleton, SkeletonForm } from '../../../../components/ui/skeleton';

export default function Loading() {
  return (
    <PageSkeleton title="Account" back>
      <SkeletonForm fields={2} />
    </PageSkeleton>
  );
}
