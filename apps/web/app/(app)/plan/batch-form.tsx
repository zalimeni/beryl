'use client';

import { useActionState } from 'react';
import { BATCHES, batchLabel } from '@beryl/core';
import { idle } from '../../../lib/forms';
import { setBatchAction } from './actions';

/**
 * Set how many times a planned meal is made (#381). Its sides and dessert
 * follow. Works without JavaScript: a select and a button.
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
  const selectId = `batch-${entryId}`;
  return (
    <form action={action} className="plan-remove plan-batch">
      <input type="hidden" name="entry_id" value={entryId} />
      <label htmlFor={selectId}>
        Batch<span className="visually-hidden"> for {title}</span>
      </label>{' '}
      <select id={selectId} name="batch" defaultValue={String(batch)} disabled={pending}>
        {BATCHES.map((choice) => (
          <option key={choice} value={String(choice)}>
            {`×${batchLabel(choice)}`}
          </option>
        ))}
      </select>{' '}
      <button type="submit" className="btn btn-secondary" disabled={pending}>
        Set batch<span className="visually-hidden"> for {title}</span>
      </button>
      {state.status === 'error' ? (
        <p role="alert" className="error">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
