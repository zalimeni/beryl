import { PageSkeleton, SkeletonFilters, SkeletonRecipeList } from '../../../components/ui/skeleton';

import { RecipeTabs } from './recipe-tabs';

// The recipe list: the sub tabs, the search card, then the list.
export default function Loading() {
  return (
    <PageSkeleton>
      <RecipeTabs current="recipes" />
      <div className="filters">
        <SkeletonFilters />
      </div>
      <SkeletonRecipeList />
    </PageSkeleton>
  );
}
