import type { Metadata } from 'next';
import Form from 'next/form';
import { notFound } from 'next/navigation';
import { canLogCookedOn, isPlanDate, type RecipeCourse } from '@beryl/core';
import { Card } from '../../../../components/ui/card';
import { Page } from '../../../../components/ui/page';
import { requireRole } from '../../../../lib/auth/session';
import { TAB_ROLES } from '../../../../lib/nav/tabs';
import { dayLabel } from '../../../../lib/plan/format';
import { isUuid } from '../../../../lib/plan/input';
import { loadEarlierNotes } from '../../../../lib/plan/notes-history';
import { suggestNotes } from '../../../../lib/plan/notes';
import { loadFrozenLeftovers } from '../../../../lib/plan/leftovers-prompt';
import { loadLeftoverRecipeIds } from '../../../../lib/plan/leftovers';
import { pickHref, weekHref } from '../../../../lib/plan/links';
import { courseForKind, isExtraKind, orderByCourse } from '../../../../lib/plan/meals';
import { canHoldNote } from '../../../../lib/plan/notes';
import { SLOT_LABELS, isPlanSlot } from '../../../../lib/plan/options';
import { loadRecipeCourses } from '../../../../lib/plan/courses';
import { getPlanEntry, listExtras, loadHouseholdToday } from '../../../../lib/plan/queries';
import { mainsOnly, onlyMains, pickDetail } from '../../../../lib/plan/picker-rows';
import { offersInOrder } from '../../../../lib/plan/select';
import { loadSuggestions } from '../../../../lib/plan/suggestions';
import { MAX_LIMIT, parseFilters, type SearchParamsInput } from '../../../../lib/recipes/filters';
import { listRecipes } from '../../../../lib/recipes/queries';
import { loadDependentLeftovers, loadSwapStep } from '../../../../lib/plan/swap';
import { PickRecipeForm } from './pick-recipe-form';
import { SwapStep } from './swap-step';

export const metadata: Metadata = { title: 'Add a meal · Beryl' };

type CourseOffer = { id: string; title: string; courses: readonly RecipeCourse[] };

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
  // `meal` adds a side or dessert to that meal. `kind` says which.
  const mealId = first(params.meal);
  const addingExtra = !swapping && mealId !== '';
  if (addingExtra && !isUuid(mealId)) notFound();
  const kindParam = first(params.kind);
  const kind = isExtraKind(kindParam) ? kindParam : 'side';
  // `log=1` logs a cooked meal that was not planned, on today or earlier.
  const logging = !swapping && first(params.log) === '1';
  if (logging && !canLogCookedOn(first(params.on), await loadHouseholdToday())) notFound();

  const entry = swapping ? await getPlanEntry(swapId) : null;
  // A note has no recipe to swap.
  if (swapping && (entry === null || entry.recipeId === null)) notFound();
  const meal = addingExtra ? await getPlanEntry(mealId) : null;
  // A side goes on a main, never on another side.
  if (addingExtra && (meal === null || meal.mealId !== null || meal.recipeId === null)) notFound();
  const day = entry?.plannedOn ?? meal?.plannedOn ?? first(params.on);
  if (!isPlanDate(day)) notFound();

  // A swap of a meal that later leftovers use asks about them first (#448).
  // `to` is the chosen recipe. With no leftovers it is ignored.
  const dependents = entry ? await loadDependentLeftovers(entry) : [];
  const toParam = first(params.to);
  if (entry && dependents.length > 0 && isUuid(toParam)) {
    if (toParam === entry.recipeId) notFound();
    const step = await loadSwapStep(entry.id, toParam);
    if (step === null) notFound();
    return (
      <Page back={{ href: pickHref(day, entry.id), label: 'Back to the recipes' }}>
        <SwapStep
          day={day}
          entryId={entry.id}
          recipeId={toParam}
          oldTitle={entry.recipeTitle}
          newTitle={step.newTitle}
          leftoverDays={step.dependents.map((d) => dayLabel(d.plannedOn))}
          hasBatch={step.hasBatch}
          initialBatch={step.batch}
          leftoverIds={step.dependents.map((d) => d.id)}
          changed={first(params.changed) === '1'}
          cancelHref={weekHref(day, day)}
        />
      </Page>
    );
  }

  // The picker lists recipes that are not retired, with the wanted course
  // first, then recipes with no course, then the rest. A meal wants a main.
  const course = courseForKind(addingExtra ? kind : 'main');
  const filters = { ...parseFilters({ q: params.q }), limit: MAX_LIMIT };
  // With no search, a few ranked options lead the list, those not cooked
  // lately first (#25).
  const searched = filters.q !== '';
  // Leftovers offers only food that will exist: planned earlier this week or
  // cooked in the last seven days. `all=1` shows every recipe instead (#350).
  const slotParam = first(params.slot);
  const slot = isPlanSlot(slotParam) ? slotParam : 'weeknight_meal';
  const leftoversOnly =
    slot === 'leftovers' && !swapping && !addingExtra && !logging && first(params.all) !== '1';
  const addingMeal = !swapping && !addingExtra && !logging;
  // Frozen offers any recipe, with search and no suggestions: it is not a cook.
  const frozen = slot === 'frozen' && addingMeal;
  // A weeknight meal or prep session lists mains only until the person asks
  // for every course (#450). A search always looks at every recipe.
  const allCourses = first(params.courses) === 'all';
  const mainsView = mainsOnly({ addingMeal, slot, searched, allCourses });
  // The kinds that list mains first. Others have no course filter to undo.
  const mainsFirstKind = mainsOnly({ addingMeal, slot, searched: false, allCourses: false });
  const showNote = addingMeal && canHoldNote(slot);
  const noteSuggestions = showNote ? suggestNotes(await loadEarlierNotes(), '') : [];
  const taken = meal?.recipeId
    ? [meal.recipeId, ...(await listExtras(meal.id)).map((e) => e.recipeId)]
    : [];
  const [recipes, courses, suggestions] = await Promise.all([
    listRecipes(filters),
    loadRecipeCourses(),
    // Frozen leads with recipes whose leftovers were frozen lately (#372).
    frozen
      ? searched
        ? Promise.resolve([])
        : loadHouseholdToday().then(loadFrozenLeftovers)
      : searched || leftoversOnly
        ? Promise.resolve([])
        : loadHouseholdToday().then((today) =>
            loadSuggestions(
              today,
              day,
              [...taken, ...(entry?.recipeId ? [entry.recipeId] : [])],
              course,
              !mainsView,
            ),
          ),
  ]);
  const ordered = leftoversOnly
    ? offersInOrder(await loadLeftoverRecipeIds(day), recipes.items)
    : frozen
      ? recipes.items.map(({ id, title }) => ({ id, title }))
      : (mainsView ? onlyMains : (all: readonly CourseOffer[]) => [...all])(
          orderByCourse(
            recipes.items
              .filter((recipe) => !taken.includes(recipe.id))
              .map(({ id, title }) => ({ id, title, courses: courses.get(id) ?? [] })),
            course,
          ),
        );
  const picks = ordered;
  const shown = picks.slice(0, PICK_LIMIT);
  // One muted line for each recipe: its course and total time.
  const detailOf = new Map(
    recipes.items.map((recipe) => [
      recipe.id,
      pickDetail(courses.get(recipe.id) ?? [], recipe.active_minutes, recipe.unattended_minutes),
    ]),
  );
  const withDetail = (offer: { id: string; title: string }) => ({
    id: offer.id,
    title: offer.title,
    detail: detailOf.get(offer.id) ?? null,
  });

  return (
    <Page back={{ href: weekHref(day, day), label: 'Back to the week' }}>
      <p>
        {entry
          ? `Swap ${entry.recipeTitle} (${SLOT_LABELS[entry.slot].toLowerCase()}) on ${dayLabel(day)}.`
          : meal
            ? `Choose ${kind === 'dessert' ? 'a dessert' : 'a side'} for ${meal.recipeTitle} on ${dayLabel(day)}.`
            : logging
              ? `Choose what was cooked on ${dayLabel(day)}.`
              : `Choose a recipe for ${dayLabel(day)}.`}
      </p>

      <Card className="filters">
        <Form action="/plan/add" className="inline" role="search">
          <input type="hidden" name="on" value={day} />
          {swapping ? <input type="hidden" name="swap" value={swapId} /> : null}
          {meal ? <input type="hidden" name="meal" value={meal.id} /> : null}
          {meal ? <input type="hidden" name="kind" value={kind} /> : null}
          {logging ? <input type="hidden" name="log" value="1" /> : null}
          {!swapping && !meal && !logging ? <input type="hidden" name="slot" value={slot} /> : null}
          {allCourses ? <input type="hidden" name="courses" value="all" /> : null}
          {first(params.all) === '1' ? <input type="hidden" name="all" value="1" /> : null}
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
        mealId={meal?.id ?? null}
        logging={logging}
        swapStepHref={entry && dependents.length > 0 ? pickHref(day, entry.id) : null}
        currentRecipeId={entry?.recipeId ?? null}
        showNote={showNote}
        noteSuggestions={noteSuggestions}
        recipes={shown.map(withDetail)}
        hasMore={leftoversOnly ? false : recipes.hasMore || picks.length > PICK_LIMIT}
        searched={searched}
        suggestions={suggestions.map(withDetail)}
        suggestionsTitle={frozen ? 'Frozen leftovers' : undefined}
        slot={slot}
        query={filters.q}
        leftoversOnly={leftoversOnly}
        courseView={mainsView ? 'mains' : mainsFirstKind && !searched ? 'all' : null}
      />
    </Page>
  );
}
