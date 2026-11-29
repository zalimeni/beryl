'use client';

import { useActionState } from 'react';
import { BATCHES, batchLabel } from '@beryl/core';
import { idle } from '../../../lib/forms';
import { setBatchAction } from './actions';

/**
 * Set how many times a planned meal is made (#381): the same chips as the
 * recipe page (½, 1, 2, 3, 4), saved on tap. Its sides and dessert follow.
 * Each chip is a submit button, so it works without JavaScript.
 *
 * The recipe page chips (`recipes/[id]/batch.tsx`) keep their choice in
 * page state and save nothing, so they cannot be shared. This reuses their
 * `choice-row` and `choice-btn` styles instead.
 */
export function BatchForm({
  entryId,
  batch,
  title,
}: {
  entryId: string;
  batch: number;
  title: string;
}) {
  const [state, action, pending] = useActionState(setBatchAction, idle);
  return (
    <form action={action} className="plan-batch">
      <input type="hidden" name="entry_id" value={entryId} />
      <div className="choice-row" role="group" aria-label={`Batch for ${title}`}>
        {BATCHES.map((choice) => (
          <button
            key={choice}
            type="submit"
            name="batch"
            value={String(choice)}
            aria-pressed={choice === batch}
            aria-label={`Batch ${batchLabel(choice)}`}
            className="btn choice-btn"
            disabled={pending}
          >
            {`×${batchLabel(choice)}`}
          </button>
        ))}
      </div>
      {state.status === 'error' ? (
        <p role="alert" className="error">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
