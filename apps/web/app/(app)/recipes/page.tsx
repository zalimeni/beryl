import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { PageIntro } from '../../../components/page-intro';
import { RecipeSearchForm } from '../../../components/recipe-search-form';
import { Card } from '../../../components/ui/card';
import { Page } from '../../../components/ui/page';
import { SkeletonRecipeList } from '../../../components/ui/skeleton';
import { requireRole } from '../../../lib/auth/session';
import { RECIPE_EDITOR_ROLES } from '../../../lib/recipes/access';
import {
  filtersToQuery,
  hasActiveFilters,
  PAGE_SIZE,
  parseFilters,
  searchKey,
  type SearchParamsInput,
  withoutEmptyParams,
} from '../../../lib/recipes/filters';
import { listRecipes } from '../../../lib/recipes/queries';
import { pickIntro } from '../../../lib/voice/intros';
import { DELETED_PARAM } from '../../../lib/recipes/draft';
import { ClearDeletedDraft } from './clear-deleted-draft';
import { EmptyList, RecipeResults } from './recipe-results';
import { RecipeTabs } from './recipe-tabs';
import { ToFixCount } from './to-fix-count';

export const metadata: Metadata = { title: 'Recipes · Beryl' };

// The intro line is picked at random for each visit, so never cache the page.
export const dynamic = 'force-dynamic';

export default async function RecipesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParamsInput>;
}) {
  const [, params, anyRecipe] = await Promise.all([
    requireRole(RECIPE_EDITOR_ROLES),
    searchParams,
    hasAnyRecipe(),
  ]);
  // Scripting off sends every field, so drop the empty ones from the address.
  const clean = withoutEmptyParams(params);
  if (clean !== null) redirect(`/recipes${clean}`);
  const filters = parseFilters(params);

  return (
    <Page>
      <RecipeTabs
        current="recipes"
        count={
          <Suspense fallback={null}>
            <ToFixCount />
          </Suspense>
        }
      />
      <ClearDeletedDraft flag={params[DELETED_PARAM]} />
      <PageIntro pose="book">{pickIntro('recipes')}</PageIntro>
      {anyRecipe ? (
        <>
          <Card className="filters">
            <RecipeSearchForm
              q={filters.q}
              status={filters.status}
              time={filters.time}
              source={filters.source}
              sort={filters.sort}
              reviewed={filters.reviewed}
              course={filters.course}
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
        </>
      ) : (
        // Nothing to search or filter yet, so the panel stands alone.
        <EmptyList filtered={false} />
      )}
    </Page>
  );
}

/**
 * True when the household has any recipe the list would show, whatever the
 * search. One row is enough. It is how the page tells an empty book from a
 * search with no match.
 */
async function hasAnyRecipe(): Promise<boolean> {
  const { items } = await listRecipes({ ...parseFilters({}), limit: 1 });
  return items.length > 0;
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
