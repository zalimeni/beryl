import Link from 'next/link';
import { Card } from '../../../components/ui/card';
import { ListCard } from '../../../components/ui/list-card';
import { CookPicture, LogoBust } from '../../../components/ui/logo';
import { PickBox, PickTitle } from '../../../components/ui/pick-box';
import { RolePill, StatusPill } from '../../../components/ui/pill';
import { getAppearance } from '../../../lib/appearance/server';
import {
  filtersToQuery,
  hasActiveFilters,
  listPaging,
  MAX_LIMIT,
  type RecipeFilters,
} from '../../../lib/recipes/filters';
import { missingPartsLabel } from '../../../lib/attention/missing-parts';
import { formatTimes } from '../../../lib/recipes/format';
import { recipeStatus, ROLE_LABELS } from '../../../lib/recipes/options';
import { signRecipeImages } from '../../../lib/recipes/images/storage';
import { createRecipesClient } from '../../../lib/recipes/db';
import { listRecipes, loadTagsInUse, type RecipeListItem } from '../../../lib/recipes/queries';
import { BulkStatusForm } from './bulk-status-form';

const REVIEW_NOTE = 'Some ingredients need a check';
const NEW_WORDINGS_NOTE = 'New ingredients to match';

/**
 * The marker text for a row, or undefined when the recipe needs no check. A
 * missing part comes first (#401). When every flagged line is only a new
 * wording, the note says so; any other flagged line gets the general note.
 */
export function reviewNote(recipe: RecipeListItem): string | undefined {
  if (!recipe.needs_review) return undefined;
  const missing = missingPartsLabel({
    missingIngredients: recipe.missing_ingredients,
    missingSteps: recipe.missing_steps,
  });
  if (missing) return missing;
  return recipe.unmatched_only ? NEW_WORDINGS_NOTE : REVIEW_NOTE;
}

/** The times as short phrases, in the order they are shown. */
function detailParts(recipe: RecipeListItem): string[] {
  const times = formatTimes(recipe.active_minutes, recipe.unattended_minutes);
  return times !== null ? [times] : [];
}

/**
 * One compact row. It is the same row in select mode: the tick box is always
 * in the markup, and select mode only turns it on and makes the title its
 * label. `ListRow` has no tick box, so the row is drawn here with its classes.
 */
function CompactRow({ recipe, selecting }: { recipe: RecipeListItem; selecting: boolean }) {
  const pick = { name: 'id', value: recipe.id, active: selecting };
  return (
    <li className="list-row">
      <PickBox pick={pick} />
      <div className="list-row-text">
        <PickTitle pick={pick} href={`/recipes/${recipe.id}`} className="stretched list-row-title">
          {recipe.title}
        </PickTitle>
        <p className="list-row-summary">
          {[ROLE_LABELS[recipe.role], ...detailParts(recipe)].join(' · ')}
        </p>
        {reviewNote(recipe) ? <p className="flag">{reviewNote(recipe)}</p> : null}
      </div>
      <StatusPill status={recipeStatus(recipe.status)} />
    </li>
  );
}

/**
 * The panel for an empty list. `filtered` is a search or filter with no match,
 * and not filtered is a household with no recipes at all.
 */
export function EmptyList({ filtered }: { filtered: boolean }) {
  return (
    <div className="empty" role="status">
      {filtered ? <LogoBust size={120} /> : <CookPicture pose="book" size={120} />}
      <p>{filtered ? 'No recipes match these filters.' : 'No recipes in the book yet.'}</p>
      <Link href="/recipes/new" className="btn btn-dashed">
        Add recipe
      </Link>
    </div>
  );
}

/** Enter or leave select mode. The filters and the page size stay. */
function SelectToggle({ filters }: { filters: RecipeFilters }) {
  return (
    <p className="select-toggle">
      <Link
        href={`/recipes${filtersToQuery(filters, { select: !filters.select })}`}
        className="btn btn-secondary"
        scroll={false}
      >
        {filters.select ? 'Done' : 'Select'}
      </Link>
    </p>
  );
}

/** "Load more" below the list, or a note when the list is at its cap. */
function ListPaging({ filters, hasMore }: { filters: RecipeFilters; hasMore: boolean }) {
  const paging = listPaging(filters, hasMore);
  if (paging.kind === 'end') return null;
  if (paging.kind === 'cap') {
    return (
      <p className="load-more">Showing the first {MAX_LIMIT}. Search or filter to see others.</p>
    );
  }
  return (
    <p className="load-more">
      <Link
        href={`/recipes${filtersToQuery(filters, { limit: paging.limit })}`}
        className="btn btn-secondary"
        scroll={false}
      >
        Load more
      </Link>
    </p>
  );
}

/**
 * The recipes that match `filters`: cards or rows by density, an empty note,
 * and "Load more". The list has one markup in both modes, inside the bulk form.
 * Select mode (`filters.select`) turns on each row's tick box, makes the title
 * its label, and adds the bulk bar, so the rows keep their size, order, and
 * pictures. It loads its own data, so the page can show the search form at
 * once and put this behind a `Suspense` boundary with a loading state. The
 * page has already checked the role, and row-level security guards the query.
 */
export async function RecipeResults({ filters }: { filters: RecipeFilters }) {
  const [{ density }, { items, hasMore }, tags] = await Promise.all([
    getAppearance(),
    listRecipes(filters),
    filters.select ? loadTagsInUse() : [],
  ]);
  const filtered = hasActiveFilters(filters);
  // Only the roomy cards show a picture, in select mode too. Signing makes one call for the page.
  const thumbs =
    items.length > 0 && density !== 'compact'
      ? await signRecipeImages(await createRecipesClient(), items, 'thumb')
      : new Map<string, string>();

  return (
    <>
      {items.length > 0 || filters.select ? <SelectToggle filters={filters} /> : null}
      {/* In select mode the form stays when the list empties, as when a tag
          comes off every recipe filtered by it, so the result line stays. */}
      {items.length === 0 && !filters.select ? (
        <EmptyList filtered={filtered} />
      ) : (
        <BulkStatusForm selecting={filters.select} tags={tags}>
          {items.length === 0 ? (
            <EmptyList filtered={filtered} />
          ) : density === 'compact' ? (
            <Card flush>
              <ul className="row-list" data-select={filters.select ? '' : undefined}>
                {items.map((recipe) => (
                  <CompactRow key={recipe.id} recipe={recipe} selecting={filters.select} />
                ))}
              </ul>
            </Card>
          ) : (
            <ul className="card-list" data-select={filters.select ? '' : undefined}>
              {items.map((recipe) => (
                <ListCard
                  key={recipe.id}
                  href={`/recipes/${recipe.id}`}
                  title={recipe.title}
                  meta={detailParts(recipe).join(' · ') || undefined}
                  pills={
                    <>
                      <StatusPill status={recipeStatus(recipe.status)} />
                      <RolePill role={recipe.role} />
                    </>
                  }
                  note={reviewNote(recipe)}
                  imageSrc={thumbs.get(recipe.id)}
                  pick={{ name: 'id', value: recipe.id, active: filters.select }}
                />
              ))}
            </ul>
          )}
        </BulkStatusForm>
      )}

      <ListPaging filters={filters} hasMore={hasMore} />
    </>
  );
}
