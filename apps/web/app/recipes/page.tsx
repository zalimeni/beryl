import type { Metadata } from 'next';
import Link from 'next/link';
import { SiteHeader } from '../../components/site-header';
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
import { RECIPE_ROLES, ROLE_LABELS, STATUS_LABELS } from '../../lib/recipes/options';
import { listRecipes } from '../../lib/recipes/queries';

export const metadata: Metadata = { title: 'Recipes · Beryl' };

export default async function RecipesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParamsInput>;
}) {
  // Convenience check. RLS returns no recipe rows to other roles anyway.
  const member = await requireRole(RECIPE_EDITOR_ROLES);
  const filters = parseFilters(await searchParams);
  const { items, hasMore } = await listRecipes(filters);
  const filtered = hasActiveFilters(filters);

  return (
    <>
      <SiteHeader role={member.role} />
      <main className="page recipes-page">
        <div className="page-heading">
          <h1>Recipes</h1>
          <Link href="/recipes/new" className="button primary">
            Add recipe
          </Link>
          <Link href="/recipes/import" className="button">
            Import from web
          </Link>
        </div>

        <form method="get" action="/recipes" className="filters" role="search">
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
            <button type="submit">Search</button>
            {filtered ? <Link href="/recipes">Clear filters</Link> : null}
          </div>
        </form>

        {items.length === 0 ? (
          <div className="empty" role="status">
            <p>{filtered ? 'No recipes match these filters.' : 'No recipes yet.'}</p>
            <Link href="/recipes/new" className="button primary">
              Add recipe
            </Link>
          </div>
        ) : (
          <ul className="recipe-list">
            {items.map((recipe) => {
              const times = formatTimes(recipe.active_minutes, recipe.unattended_minutes);
              return (
                <li key={recipe.id} className="recipe-row">
                  <h2>
                    <Link href={`/recipes/${recipe.id}`}>{recipe.title}</Link>
                  </h2>
                  <p className="meta">
                    <span className={`badge status-${recipe.status}`}>
                      {STATUS_LABELS[recipe.status]}
                    </span>
                    <span>{ROLE_LABELS[recipe.role]}</span>
                    {recipe.rating !== null ? <span>{formatRating(recipe.rating)}</span> : null}
                    {times ? <span>{times}</span> : null}
                  </p>
                  {recipe.needs_review ? (
                    <p className="flag">Some ingredients need a check</p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}

        {hasMore ? (
          <p className="load-more">
            <Link
              href={`/recipes${filtersToQuery(filters, { limit: filters.limit + PAGE_SIZE })}`}
              className="button"
              scroll={false}
            >
              Load more
            </Link>
          </p>
        ) : null}
      </main>
    </>
  );
}
