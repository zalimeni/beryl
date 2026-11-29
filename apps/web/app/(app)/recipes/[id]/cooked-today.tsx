'use client';

import { useActionState, useState } from 'react';
import { idle } from '../../../../lib/forms';
import { VOICE } from '../../../../lib/voice/phrases';
import { LeftoversPrompt } from '../../plan/leftovers-prompt';
import { cookedTodayAction } from '../actions';
import type { CookedTodayState } from './cooked-today-state';

/**
 * Log this recipe as cooked today. Each tap logs one more meal. When the cook
 * is a planned meal and the household wants it, the "Leftovers?" card from the
 * Plan page shows below (#460). "None" closes it and records nothing.
 */
export function CookedToday({
  recipeId,
  label = 'Cooked today',
}: {
  recipeId: string;
  label?: string;
}) {
  const [state, action, pending] = useActionState<CookedTodayState, FormData>(
    cookedTodayAction,
    idle,
  );
  // The offer a person closed, so the card stays closed until the next cook.
  const [closed, setClosed] = useState<CookedTodayState | null>(null);
  const offer = state.leftovers && closed !== state ? state.leftovers : null;
  return (
    <>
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
      {offer ? (
        <LeftoversPrompt
          entryId={offer.entryId}
          title={offer.recipeTitle}
          plannedOn={offer.plannedOn}
          days={offer.days}
          defaultDay={offer.defaultDay}
          hint={VOICE.noRush}
          onNone={() => setClosed(state)}
        />
      ) : null}
    </>
  );
}
