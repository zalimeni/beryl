import { PageSkeleton, SkeletonCards, SkeletonForm } from '../../../components/ui/skeleton';

// The Import page: the heading, the link form, then the list of things to fix.
export default function Loading() {
  return (
    <PageSkeleton title="Import">
      <SkeletonForm fields={1} />
      <SkeletonCards count={2} lines={3} />
    </PageSkeleton>
  );
}
