import { PageSkeleton, SkeletonCard, SkeletonRecipeList } from '../../../components/ui/skeleton';

// The recipe list: the band with its action, the search card, then the list.
export default function Loading() {
  return (
    <PageSkeleton title="Recipes" action>
      <div className="filters">
        <SkeletonCard lines={3} />
      </div>
      <SkeletonRecipeList />
    </PageSkeleton>
  );
}
