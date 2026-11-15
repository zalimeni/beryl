'use client';

import { useActionState } from 'react';
import { idle, type FormState } from '../../lib/forms';
import { RATINGS, RECIPE_STATUSES, STATUS_LABELS } from '../../lib/recipes/options';
import type { RecipeStatus } from '../../lib/supabase/types/recipes';
import { setRatingAction, setStatusAction } from './actions';

function Message({ state }: { state: FormState }) {
  if (state.status === 'idle') return null;
  return (
    <p className={state.status} role={state.status === 'error' ? 'alert' : 'status'}>
      {state.message}
    </p>
  );
}

interface QuickActionsProps {
  recipeId: string;
  status: RecipeStatus;
  rating: number | null;
}

/** Change status and rating without opening the editor. */
export function QuickActions({ recipeId, status, rating }: QuickActionsProps) {
  const [statusState, statusAction, statusPending] = useActionState(setStatusAction, idle);
  const [ratingState, ratingAction, ratingPending] = useActionState(setRatingAction, idle);

  return (
    <section aria-label="Quick actions" className="quick-actions">
      <form action={statusAction}>
        <fieldset disabled={statusPending}>
          <legend>Status</legend>
          <input type="hidden" name="id" value={recipeId} />
          <div className="choice-row">
            {RECIPE_STATUSES.map((choice) => (
              <button
                key={choice}
                type="submit"
                name="status"
                value={choice}
                aria-pressed={choice === status}
                className={choice === status ? 'choice selected' : 'choice'}
              >
                {choice === 'retired' && status !== 'retired' ? 'Retire' : STATUS_LABELS[choice]}
              </button>
            ))}
          </div>
        </fieldset>
        <Message state={statusState} />
      </form>

      <form action={ratingAction}>
        <fieldset disabled={ratingPending}>
          <legend>Rating</legend>
          <input type="hidden" name="id" value={recipeId} />
          <div className="choice-row">
            {RATINGS.map((choice) => (
              <button
                key={choice}
                type="submit"
                name="rating"
                value={choice}
                aria-pressed={choice === rating}
                aria-label={`${choice} out of 5`}
                className={choice === rating ? 'choice selected' : 'choice'}
              >
                {choice}
              </button>
            ))}
            {rating !== null ? (
              <button type="submit" name="rating" value="" className="choice">
                Clear
              </button>
            ) : null}
          </div>
        </fieldset>
        <Message state={ratingState} />
      </form>
    </section>
  );
}
