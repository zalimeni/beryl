import { PageSkeleton, SkeletonForm } from '../../../../components/ui/skeleton';

export default function Loading() {
  return (
    <PageSkeleton title="Appearance" back>
      <SkeletonForm fields={2} />
    </PageSkeleton>
  );
}
