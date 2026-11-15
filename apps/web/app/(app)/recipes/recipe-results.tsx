import Link from 'next/link';
import { Card } from '../../../components/ui/card';
import { ListCard } from '../../../components/ui/list-card';
import { ListRow } from '../../../components/ui/list-row';
import { RolePill, StatusPill } from '../../../components/ui/pill';
import { getAppearance } from '../../../lib/appearance/server';
import {
  filtersToQuery,
  hasActiveFilters,
  PAGE_SIZE,
  type RecipeFilters,
} from '../../../lib/recipes/filters';
import { formatRating, formatTimes } from '../../../lib/recipes/format';
import { ROLE_LABELS } from '../../../lib/recipes/options';
import { listRecipes } from '../../../lib/recipes/queries';

const REVIEW_NOTE = 'Some ingredients need a check';

type RecipeSummary = Awaited<ReturnType<typeof listRecipes>>['items'][number];

/** The times and rating as short phrases, in the order they are shown. */
function detailParts(recipe: RecipeSummary): string[] {
  const times = formatTimes(recipe.active_minutes, recipe.unattended_minutes);
  return [times, recipe.rating !== null ? formatRating(recipe.rating) : null].filter(
    (part): part is string => part !== null,
  );
}

/**
 * The recipes that match `filters`: cards or rows by density, an empty note,
 * and "Load more". It loads its own data, so the page can show the search form
 * at once and put this behind a `Suspense` boundary with a loading state. The
 * page has already checked the role, and row-level security guards the query.
 */
export async function RecipeResults({ filters }: { filters: RecipeFilters }) {
  const [{ density }, { items, hasMore }] = await Promise.all([
    getAppearance(),
    listRecipes(filters),
  ]);
  const filtered = hasActiveFilters(filters);

  return (
    <>
      {items.length === 0 ? (
        <div className="empty" role="status">
          <p>{filtered ? 'No recipes match these filters.' : 'No recipes yet.'}</p>
          <Link href="/recipes/new" className="btn btn-dashed">
            Add recipe
          </Link>
        </div>
      ) : density === 'compact' ? (
        <Card flush>
          <ul className="row-list">
            {items.map((recipe) => (
              <ListRow
                key={recipe.id}
                href={`/recipes/${recipe.id}`}
                title={recipe.title}
                summary={[ROLE_LABELS[recipe.role], ...detailParts(recipe)].join(' · ')}
                trailing={<StatusPill status={recipe.status} />}
                note={recipe.needs_review ? REVIEW_NOTE : undefined}
              />
            ))}
          </ul>
        </Card>
      ) : (
        <ul className="card-list">
          {items.map((recipe) => (
            <ListCard
              key={recipe.id}
              href={`/recipes/${recipe.id}`}
              title={recipe.title}
              meta={detailParts(recipe).join(' · ') || undefined}
              pills={
                <>
                  <StatusPill status={recipe.status} />
                  <RolePill role={recipe.role} />
                </>
              }
              note={recipe.needs_review ? REVIEW_NOTE : undefined}
            />
          ))}
        </ul>
      )}

      {hasMore ? (
        <p className="load-more">
          <Link
            href={`/recipes${filtersToQuery(filters, { limit: filters.limit + PAGE_SIZE })}`}
            className="btn btn-secondary"
            scroll={false}
          >
            Load more
          </Link>
        </p>
      ) : null}
    </>
  );
}
