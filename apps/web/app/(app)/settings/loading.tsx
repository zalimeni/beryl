import { PageSkeleton, SkeletonRows } from '../../../components/ui/skeleton';

// The frame for every page under Settings. The More page itself has the real
// rows in its first paint, so this frame shows only while a section loads.
export default function Loading() {
  return (
    <PageSkeleton>
      <SkeletonRows count={5} />
    </PageSkeleton>
  );
}
