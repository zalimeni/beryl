import { PageSkeleton, SkeletonFilters, SkeletonRecipeList } from '../../../components/ui/skeleton';

// The recipe list: the heading, the search card, then the list.
export default function Loading() {
  return (
    <PageSkeleton>
      <div className="filters">
        <SkeletonFilters />
      </div>
      <SkeletonRecipeList />
    </PageSkeleton>
  );
}
