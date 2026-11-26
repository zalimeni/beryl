'use client';

import { useActionState } from 'react';
import { idle, type FormState } from '../../../lib/forms';
import { RECIPE_STATUSES, STATUS_LABELS } from '../../../lib/recipes/options';
import type { RecipeStatus } from '../../../lib/recipes/types';
import { setStatusAction } from './actions';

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
}

/** Change status without opening the editor. */
export function QuickActions({ recipeId, status }: QuickActionsProps) {
  const [statusState, statusAction, statusPending] = useActionState(setStatusAction, idle);

  return (
    <section aria-label="Quick actions" className="quick-actions card">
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
                className="btn choice-btn"
              >
                {choice === 'retired' && status !== 'retired' ? 'Retire' : STATUS_LABELS[choice]}
              </button>
            ))}
          </div>
        </fieldset>
        <Message state={statusState} />
      </form>
    </section>
  );
}
