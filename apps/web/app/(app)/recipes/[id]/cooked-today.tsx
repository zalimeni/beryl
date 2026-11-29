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
 * Plan page shows (#460). "None" closes it and records nothing.
 *
 * In the sticky action bar (`bar`) the form takes part in the bar's grid: the
 * button is one of the two equal buttons, and the message and the prompt take
 * the full row above them, so nothing sits under the bar.
 */
export function CookedToday({
  recipeId,
  label = 'Cooked today',
  bar = false,
}: {
  recipeId: string;
  label?: string;
  bar?: boolean;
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
      <form action={action} className={bar ? 'cooked-today cooked-today-bar' : 'cooked-today'}>
        <input type="hidden" name="recipe_id" value={recipeId} />
        <button
          type="submit"
          className={bar ? 'btn btn-primary' : 'btn btn-secondary'}
          disabled={pending}
        >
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
