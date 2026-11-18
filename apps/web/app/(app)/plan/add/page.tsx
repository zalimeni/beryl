import type { Metadata } from 'next';
import Form from 'next/form';
import { notFound } from 'next/navigation';
import { canLogCookedOn, isPlanDate } from '@beryl/core';
import { Card } from '../../../../components/ui/card';
import { Page } from '../../../../components/ui/page';
import { requireRole } from '../../../../lib/auth/session';
import { TAB_ROLES } from '../../../../lib/nav/tabs';
import { dayLabel } from '../../../../lib/plan/format';
import { isUuid } from '../../../../lib/plan/input';
import { weekHref } from '../../../../lib/plan/links';
import { SLOT_LABELS } from '../../../../lib/plan/options';
import { getPlanEntry, loadHouseholdToday } from '../../../../lib/plan/queries';
import { loadSuggestions } from '../../../../lib/plan/suggestions';
import { parseFilters, type SearchParamsInput } from '../../../../lib/recipes/filters';
import { listRecipes } from '../../../../lib/recipes/queries';
import { PickRecipeForm } from './pick-recipe-form';

export const metadata: Metadata = { title: 'Add a meal · Beryl' };

/** How many recipes the picker lists. A search narrows the rest. */
const PICK_LIMIT = 30;

function first(value: string | string[] | undefined): string {
  return typeof value === 'string' ? value : '';
}

export default async function AddMealPage({
  searchParams,
}: {
  searchParams: Promise<SearchParamsInput>;
}) {
  const [, params] = await Promise.all([requireRole(TAB_ROLES.plan), searchParams]);
  const swapId = first(params.swap);
  const swapping = swapId !== '';
  if (swapping && !isUuid(swapId)) notFound();
  // `log=1` logs a cooked meal that was not planned, on today or earlier.
  const logging = !swapping && first(params.log) === '1';
  if (logging && !canLogCookedOn(first(params.on), await loadHouseholdToday())) notFound();

  const entry = swapping ? await getPlanEntry(swapId) : null;
  if (swapping && entry === null) notFound();
  const day = entry?.plannedOn ?? first(params.on);
  if (!isPlanDate(day)) notFound();

  // The picker lists recipes that are not retired, newest first, like the
  // recipe list with no filters.
  const filters = { ...parseFilters({ q: params.q }), limit: PICK_LIMIT };
  // With no search, a few ranked options lead the list, those not cooked
  // lately first (#25).
  const searched = filters.q !== '';
  const [recipes, suggestions] = await Promise.all([
    listRecipes(filters),
    searched
      ? Promise.resolve([])
      : loadHouseholdToday().then((today) => loadSuggestions(today, entry?.recipeId ?? null)),
  ]);

  return (
    <Page back={{ href: weekHref(day, day), label: 'Back to the week' }}>
      <p>
        {entry
          ? `Swap ${entry.recipeTitle} (${SLOT_LABELS[entry.slot].toLowerCase()}) on ${dayLabel(day)}.`
          : logging
            ? `Choose what was cooked on ${dayLabel(day)}.`
            : `Choose a recipe for ${dayLabel(day)}.`}
      </p>

      <Card className="filters">
        <Form action="/plan/add" className="inline" role="search">
          <input type="hidden" name="on" value={day} />
          {swapping ? <input type="hidden" name="swap" value={swapId} /> : null}
          {logging ? <input type="hidden" name="log" value="1" /> : null}
          <div className="field">
            <label htmlFor="plan-q">Search recipes</label>
            <input id="plan-q" name="q" type="search" defaultValue={filters.q} />
          </div>
          <button type="submit" className="btn btn-secondary">
            Search
          </button>
        </Form>
      </Card>

      <PickRecipeForm
        day={day}
        swapId={entry?.id ?? null}
        logging={logging}
        currentRecipeId={entry?.recipeId ?? null}
        recipes={recipes.items.map(({ id, title }) => ({ id, title }))}
        hasMore={recipes.hasMore}
        searched={searched}
        suggestions={suggestions}
      />
    </Page>
  );
}
