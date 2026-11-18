import { PageSkeleton, SkeletonCard, SkeletonRecipeList } from '../../../../components/ui/skeleton';

export default function Loading() {
  return (
    <PageSkeleton back>
      <SkeletonCard />
      <SkeletonRecipeList />
    </PageSkeleton>
  );
}
