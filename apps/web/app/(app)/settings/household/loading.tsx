import { PageSkeleton, SkeletonForm } from '../../../../components/ui/skeleton';

export default function Loading() {
  return (
    <PageSkeleton back>
      <SkeletonForm fields={6} />
    </PageSkeleton>
  );
}
