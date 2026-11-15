import type { Metadata } from 'next';
import Link from 'next/link';
import { SiteHeader } from '../../components/site-header';
import { Card } from '../../components/ui/card';
import { ListCard } from '../../components/ui/list-card';
import { ListRow } from '../../components/ui/list-row';
import { Page } from '../../components/ui/page';
import { RolePill, StatusPill } from '../../components/ui/pill';
import { getAppearance } from '../../lib/appearance/server';
import { requireRole } from '../../lib/auth/session';
import { RECIPE_EDITOR_ROLES } from '../../lib/recipes/access';
import {
  filtersToQuery,
  hasActiveFilters,
  PAGE_SIZE,
  parseFilters,
  ROLE_FILTER_LABELS,
  STATUS_FILTER_LABELS,
  STATUS_FILTERS,
  type SearchParamsInput,
} from '../../lib/recipes/filters';
import { formatRating, formatTimes } from '../../lib/recipes/format';
import { RECIPE_ROLES, ROLE_LABELS } from '../../lib/recipes/options';
import { listRecipes } from '../../lib/recipes/queries';

export const metadata: Metadata = { title: 'Recipes · Beryl' };

const REVIEW_NOTE = 'Some ingredients need a check';

type RecipeSummary = Awaited<ReturnType<typeof listRecipes>>['items'][number];

/** The times and rating as short phrases, in the order they are shown. */
function detailParts(recipe: RecipeSummary): string[] {
  const times = formatTimes(recipe.active_minutes, recipe.unattended_minutes);
  return [times, recipe.rating !== null ? formatRating(recipe.rating) : null].filter(
    (part): part is string => part !== null,
  );
}

export default async function RecipesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParamsInput>;
}) {
  // Convenience check. RLS returns no recipe rows to other roles anyway.
  const member = await requireRole(RECIPE_EDITOR_ROLES);
  const filters = parseFilters(await searchParams);
  const { density } = await getAppearance();
  const { items, hasMore } = await listRecipes(filters);
  const filtered = hasActiveFilters(filters);

  return (
    <>
      <SiteHeader role={member.role} />
      <Page
        title="Recipes"
        action={
          <Link href="/recipes/new" className="btn btn-primary">
            Add recipe
          </Link>
        }
      >
        <p>
          <Link href="/recipes/import" className="btn btn-secondary">
            Import from web
          </Link>
        </p>

        <Card className="filters">
          <form method="get" action="/recipes" className="form" role="search">
            <div className="field">
              <label htmlFor="q">Search titles</label>
              <input id="q" name="q" type="search" defaultValue={filters.q} autoComplete="off" />
            </div>
            <div className="field-row">
              <div className="field">
                <label htmlFor="status">Status</label>
                <select id="status" name="status" defaultValue={filters.status}>
                  {STATUS_FILTERS.map((choice) => (
                    <option key={choice} value={choice}>
                      {STATUS_FILTER_LABELS[choice]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="role">Role</label>
                <select id="role" name="role" defaultValue={filters.role ?? ''}>
                  <option value="">Any</option>
                  {RECIPE_ROLES.map((role) => (
                    <option key={role} value={role}>
                      {ROLE_FILTER_LABELS[role]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="maxActive">Max active minutes</label>
                <input
                  id="maxActive"
                  name="maxActive"
                  type="text"
                  inputMode="numeric"
                  defaultValue={filters.maxActive ?? ''}
                  autoComplete="off"
                />
              </div>
            </div>
            <div className="form-actions">
              <button type="submit" className="btn btn-primary">
                Search
              </button>
              {filtered ? (
                <Link href="/recipes" className="link-block">
                  Clear filters
                </Link>
              ) : null}
            </div>
          </form>
        </Card>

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
      </Page>
    </>
  );
}
