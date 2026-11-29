'use client';

import Link from 'next/link';
import { useActionState, useState } from 'react';
import { BATCHES, batchLabel } from '@beryl/core';
import { Card } from '../../../../components/ui/card';
import { idle } from '../../../../lib/forms';
import { pickRecipeAction } from '../actions';
import './swap-step.css';

interface SwapStepProps {
  day: string;
  entryId: string;
  recipeId: string;
  oldTitle: string;
  newTitle: string;
  /** The days that use the leftovers, as people read them. */
  leftoverDays: readonly string[];
  /** False when the meal has no batch to change. */
  hasBatch: boolean;
  /** The batch to start from. */
  initialBatch: number;
  /** The leftovers entries shown, sent back so the save can check they have not changed. */
  leftoverIds: readonly string[];
  /** True when the person is sent back because the leftovers changed. */
  changed?: boolean;
  /** Where Cancel goes: the week. */
  cancelHref: string;
}

/**
 * The step before a swap is saved, for a meal that later leftovers use
 * (#448). It lists the days, asks Keep leftovers (ticked), and shows the
 * batch with the same chips as the plan card. The chips only choose here:
 * the swap button saves the swap, the leftovers, and the batch together.
 */
export function SwapStep({
  day,
  entryId,
  recipeId,
  oldTitle,
  newTitle,
  leftoverDays,
  hasBatch,
  initialBatch,
  leftoverIds,
  changed = false,
  cancelHref,
}: SwapStepProps) {
  const [state, action, pending] = useActionState(pickRecipeAction, idle);
  const [batch, setBatch] = useState(initialBatch);
  const [keep, setKeep] = useState(true);
  const many = leftoverDays.length > 1;
  return (
    <form action={action} className="form">
      <input type="hidden" name="on" value={day} />
      <input type="hidden" name="swap" value={entryId} />
      <input type="hidden" name="recipe_id" value={recipeId} />
      <input type="hidden" name="leftovers_step" value="1" />
      {leftoverIds.map((id) => (
        <input key={id} type="hidden" name="leftover_id" value={id} />
      ))}
      {hasBatch ? <input type="hidden" name="batch" value={String(batch)} /> : null}
      <fieldset disabled={pending}>
        {changed ? (
          <p role="alert" className="error">
            The leftovers have changed. Look again, then swap.
          </p>
        ) : null}
        <Card>
          <h2>{`Swap ${oldTitle} for ${newTitle}`}</h2>
          <p>{`${many ? 'These days use' : 'This day uses'} the leftovers of ${oldTitle}:`}</p>
          <ul className="swap-step-days">
            {leftoverDays.map((label) => (
              <li key={label}>{label}</li>
            ))}
          </ul>
          <label className="check">
            <input
              type="checkbox"
              name="keep_leftovers"
              value="1"
              checked={keep}
              onChange={(event) => setKeep(event.target.checked)}
            />
            Keep leftovers
          </label>
          <p className="hint" aria-live="polite">
            {keep
              ? `${many ? 'Those leftovers' : 'The leftovers'} will be of ${newTitle}.`
              : `${many ? 'Those leftovers' : 'The leftovers'} will be removed from the plan, with any sides and dessert on them.`}
          </p>
        </Card>

        {hasBatch ? (
          <Card>
            <h2 id="swap-step-batch">Batch</h2>
            <div className="plan-batch swap-step-batch">
              <div className="choice-row" role="group" aria-labelledby="swap-step-batch">
                {BATCHES.map((choice) => (
                  <button
                    key={choice}
                    type="button"
                    aria-pressed={choice === batch}
                    aria-label={`Batch ${batchLabel(choice)}`}
                    className="btn choice-btn"
                    onClick={() => setBatch(choice)}
                  >
                    {`×${batchLabel(choice)}`}
                  </button>
                ))}
              </div>
            </div>
            <p className="hint">
              {`The leftovers ${many ? 'days' : 'day'} depend on the batch. A smaller batch may leave too little for ${many ? 'them' : 'it'}.`}
            </p>
          </Card>
        ) : null}

        {state.status === 'error' ? (
          <p role="alert" className="error">
            {state.message}
          </p>
        ) : null}

        <div className="swap-step-actions">
          <button type="submit" className="btn btn-primary">
            Swap
          </button>
          <Link href={cancelHref} className="btn btn-secondary">
            Cancel
          </Link>
        </div>
      </fieldset>
    </form>
  );
}
