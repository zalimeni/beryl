'use client';

import { useActionState } from 'react';
import { idle } from '../../../../lib/forms';
import { cookedTodayAction } from '../actions';

/** Log this recipe as cooked today. Each tap logs one more meal. */
export function CookedToday({
  recipeId,
  label = 'Cooked today',
}: {
  recipeId: string;
  label?: string;
}) {
  const [state, action, pending] = useActionState(cookedTodayAction, idle);
  return (
    <form action={action} className="cooked-today">
      <input type="hidden" name="recipe_id" value={recipeId} />
      <button type="submit" className="btn btn-secondary" disabled={pending}>
        {label}
      </button>
      {state.status === 'idle' ? null : (
        <p className={state.status} role={state.status === 'error' ? 'alert' : 'status'}>
          {state.message}
        </p>
      )}
    </form>
  );
}
