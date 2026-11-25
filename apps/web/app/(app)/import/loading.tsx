import { PageSkeleton, SkeletonForm } from '../../../components/ui/skeleton';

// The Import page: the link form, then the two file imports.
export default function Loading() {
  return (
    <PageSkeleton>
      <SkeletonForm fields={1} />
      <SkeletonForm fields={1} />
    </PageSkeleton>
  );
}
