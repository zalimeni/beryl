'use client';

import { useActionState } from 'react';
import { idle } from '../../../../lib/forms';
import { PLAN_SLOTS, SLOT_LABELS } from '../../../../lib/plan/options';
import { logCookedAction, pickRecipeAction } from '../actions';

interface PickRecipeFormProps {
  day: string;
  /** The planned meal being swapped, or null to add a new one. */
  swapId: string | null;
  /** True to log the chosen recipe as cooked on the day, not plan it. */
  logging: boolean;
  /** The recipe the swapped meal has now. It is not offered again. */
  currentRecipeId: string | null;
  recipes: readonly { id: string; title: string }[];
  hasMore: boolean;
  searched: boolean;
}

/**
 * One form for the whole list: each recipe is a submit button that sends its
 * id. Adding also sends the kind of meal chosen above the list. It works
 * without JavaScript.
 */
export function PickRecipeForm({
  day,
  swapId,
  logging,
  currentRecipeId,
  recipes,
  hasMore,
  searched,
}: PickRecipeFormProps) {
  const [state, action, pending] = useActionState(
    logging ? logCookedAction : pickRecipeAction,
    idle,
  );
  const choices = recipes.filter((recipe) => recipe.id !== currentRecipeId);

  return (
    <form action={action} className="form">
      <input type="hidden" name="on" value={day} />
      {swapId ? <input type="hidden" name="swap" value={swapId} /> : null}
      <fieldset disabled={pending}>
        {swapId || logging ? null : (
          <fieldset>
            <legend>Kind of meal</legend>
            <div className="choice-row">
              {PLAN_SLOTS.map((slot, index) => (
                <label key={slot} className="check">
                  <input type="radio" name="slot" value={slot} defaultChecked={index === 0} />
                  {SLOT_LABELS[slot]}
                </label>
              ))}
            </div>
          </fieldset>
        )}

        {state.status === 'error' ? (
          <p role="alert" className="error">
            {state.message}
          </p>
        ) : null}

        {choices.length === 0 ? (
          <div className="empty">
            <p>{searched ? 'No recipes match that search.' : 'No recipes in the book yet.'}</p>
          </div>
        ) : (
          <div className="card card-flush">
            <ul className="plan-picks">
              {choices.map((recipe) => (
                <li key={recipe.id} className="plan-pick">
                  <span>{recipe.title}</span>
                  <button
                    type="submit"
                    name="recipe_id"
                    value={recipe.id}
                    className="btn btn-primary"
                  >
                    {swapId ? 'Swap in' : logging ? 'Cooked' : 'Add'}
                    <span className="visually-hidden"> {recipe.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {hasMore ? (
          <p className="hint">Showing the newest recipes. Search to find others.</p>
        ) : null}
      </fieldset>
    </form>
  );
}
