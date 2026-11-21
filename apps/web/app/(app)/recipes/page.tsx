import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { RecipeSearchForm } from '../../../components/recipe-search-form';
import { Card } from '../../../components/ui/card';
import { Page } from '../../../components/ui/page';
import { SkeletonRecipeList } from '../../../components/ui/skeleton';
import { requireRole } from '../../../lib/auth/session';
import { RECIPE_EDITOR_ROLES } from '../../../lib/recipes/access';
import {
  filtersToQuery,
  hasActiveFilters,
  hasEmptyParam,
  PAGE_SIZE,
  parseFilters,
  searchKey,
  type SearchParamsInput,
} from '../../../lib/recipes/filters';
import { DELETED_PARAM, deletedRecipeId } from '../../../lib/recipes/draft';
import { ClearRecipeDraft } from './[id]/clear-draft';
import { RecipeResults } from './recipe-results';

export const metadata: Metadata = { title: 'Recipes · Beryl' };

export default async function RecipesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParamsInput>;
}) {
  const [, params] = await Promise.all([requireRole(RECIPE_EDITOR_ROLES), searchParams]);
  const filters = parseFilters(params);
  // A form sent with scripting off carries every field, empty or not. Send the
  // person to the same search with the empty ones dropped.
  if (hasEmptyParam(params)) redirect(`/recipes${filtersToQuery(filters)}`);

  const deletedId = deletedRecipeId(params[DELETED_PARAM]);

  return (
    <Page>
      {deletedId !== null ? <ClearRecipeDraft recipeId={deletedId} flag="edit" /> : null}
      <Card className="filters">
        <RecipeSearchForm
          q={filters.q}
          status={filters.status}
          role={filters.role}
          maxActive={filters.maxActive}
          reviewed={filters.reviewed}
          tag={filters.tag}
          clearTagHref={`/recipes${filtersToQuery(filters, { tag: null, limit: PAGE_SIZE })}`}
          select={filters.select}
          filtered={hasActiveFilters(filters)}
        />
      </Card>

      {/* A new search is a new boundary, so the skeleton shows while it loads and
          the form above stays put. "Load more" keeps the key, so the list stays. */}
      <Suspense key={searchKey(filters)} fallback={<ResultsLoading />}>
        <RecipeResults filters={filters} />
      </Suspense>
    </Page>
  );
}

/** The results' pending state: a busy region with the list skeleton in it. */
function ResultsLoading() {
  return (
    <div aria-busy="true">
      <p role="status" className="visually-hidden">
        Loading recipes
      </p>
      <div aria-hidden="true">
        <SkeletonRecipeList />
      </div>
    </div>
  );
}
