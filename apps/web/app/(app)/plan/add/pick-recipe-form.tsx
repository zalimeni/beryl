'use client';

import { useActionState } from 'react';
import { CookPicture, LogoBust } from '../../../../components/ui/logo';
import { InfoHelp } from '../../../../components/ui/info-help';
import { idle } from '../../../../lib/forms';
import { KIND_HELP } from '../../../../lib/plan/help';
import { kindHref } from '../../../../lib/plan/links';
import { PLAN_SLOTS, SLOT_LABELS, type PlanSlot } from '../../../../lib/plan/options';
import { logCookedAction, pickRecipeAction } from '../actions';

interface PickRecipeFormProps {
  day: string;
  /** The planned meal being swapped, or null to add a new one. */
  swapId: string | null;
  /** The meal that gets the chosen recipe as a side or dessert, or null. */
  mealId?: string | null;
  /** True to log the chosen recipe as cooked on the day, not plan it. */
  logging: boolean;
  /** The recipe the swapped meal has now. It is not offered again. */
  currentRecipeId: string | null;
  recipes: readonly { id: string; title: string }[];
  hasMore: boolean;
  searched: boolean;
  /** Ranked options shown above the list. Empty when searching. */
  suggestions: readonly { id: string; title: string }[];
  /** The kind of meal being added. Each kind is a link, so the list can follow it. */
  slot?: PlanSlot;
  /** The search text, kept when the kind changes. */
  query?: string;
  /** True when the list holds only food that will exist, for Leftovers. */
  leftoversOnly?: boolean;
}

/**
 * One form for the whole list: each recipe is a submit button that sends its
 * id. Adding also sends the kind of meal chosen above the list. It works
 * without JavaScript.
 */
export function PickRecipeForm({
  day,
  swapId,
  mealId = null,
  logging,
  currentRecipeId,
  recipes,
  hasMore,
  searched,
  suggestions,
  slot: chosenSlot = 'weeknight_meal',
  query = '',
  leftoversOnly = false,
}: PickRecipeFormProps) {
  const [state, action, pending] = useActionState(
    logging ? logCookedAction : pickRecipeAction,
    idle,
  );
  // A suggested recipe shows once, in Suggestions, and not again in the list.
  const suggested = new Set(suggestions.map((recipe) => recipe.id));
  const choices = recipes.filter(
    (recipe) => recipe.id !== currentRecipeId && !suggested.has(recipe.id),
  );
  const label = swapId ? 'Swap in' : logging ? 'Cooked' : 'Add';
  const pickButton = (recipe: { id: string; title: string }) => (
    <button type="submit" name="recipe_id" value={recipe.id} className="btn btn-primary">
      {label}
      <span className="visually-hidden"> {recipe.title}</span>
    </button>
  );

  return (
    <form action={action} className="form">
      <input type="hidden" name="on" value={day} />
      {swapId ? <input type="hidden" name="swap" value={swapId} /> : null}
      {mealId ? <input type="hidden" name="meal" value={mealId} /> : null}
      <fieldset disabled={pending}>
        {swapId || mealId || logging ? null : (
          <fieldset>
            <legend>Kind of meal</legend>
            <input type="hidden" name="slot" value={chosenSlot} />
            <div className="plan-kinds">
              {PLAN_SLOTS.map((slot) => {
                const help = KIND_HELP[slot];
                return (
                  <div key={slot} className="plan-kind">
                    <a
                      className="plan-kind-link"
                      href={kindHref(day, slot, query)}
                      aria-current={slot === chosenSlot ? 'true' : undefined}
                    >
                      {SLOT_LABELS[slot]}
                    </a>
                    {help ? (
                      <>
                        <p className="hint plan-kind-hint">{help.hint}</p>
                        <InfoHelp label={help.buttonLabel}>
                          {help.sheet.map((line) => (
                            <p key={line}>{line}</p>
                          ))}
                        </InfoHelp>
                      </>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </fieldset>
        )}

        {state.status === 'error' ? (
          <p role="alert" className="error">
            {state.message}
          </p>
        ) : null}

        {suggestions.length > 0 ? (
          <section aria-labelledby="plan-suggestions">
            <h2 id="plan-suggestions">Suggestions</h2>
            <p className="hint">Not made for a while, so they come first.</p>
            <div className="card card-flush">
              <ul className="plan-picks">
                {suggestions.map((recipe) => (
                  <li key={recipe.id} className="plan-pick">
                    <span>{recipe.title}</span>
                    {pickButton(recipe)}
                  </li>
                ))}
              </ul>
            </div>
          </section>
        ) : null}

        {choices.length === 0 && suggestions.length === 0 && leftoversOnly ? (
          <div className="empty">
            <p>
              {searched
                ? 'No planned or cooked recipes match that search.'
                : 'Nothing planned earlier this week or cooked in the last seven days.'}
            </p>
            <p>
              <a href={kindHref(day, chosenSlot, query, true)}>Show all recipes</a>
            </p>
          </div>
        ) : null}
        {choices.length === 0 && suggestions.length === 0 && !leftoversOnly ? (
          <div className="empty">
            {searched ? <LogoBust size={120} /> : <CookPicture pose="book" size={120} />}
            <p>{searched ? 'No recipes match that search.' : 'No recipes in the book yet.'}</p>
          </div>
        ) : null}
        {choices.length > 0 ? (
          <section aria-labelledby="plan-all-recipes">
            <h2 id="plan-all-recipes">
              {searched
                ? 'Search results'
                : leftoversOnly
                  ? 'Planned or cooked lately'
                  : 'All recipes'}
            </h2>
            {leftoversOnly ? (
              <p className="hint">
                Only food that will exist.{' '}
                <a href={kindHref(day, chosenSlot, query, true)}>Show all recipes</a>
              </p>
            ) : null}
            <div className="card card-flush">
              <ul className="plan-picks">
                {choices.map((recipe) => (
                  <li key={recipe.id} className="plan-pick">
                    <span>{recipe.title}</span>
                    {pickButton(recipe)}
                  </li>
                ))}
              </ul>
            </div>
          </section>
        ) : null}
        {hasMore ? (
          <p className="hint">Showing the newest recipes. Search to find others.</p>
        ) : null}
      </fieldset>
    </form>
  );
}
