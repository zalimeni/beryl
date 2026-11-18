'use client';

import { useActionState } from 'react';
import { idle } from '../../../lib/forms';
import { removeMealAction } from './actions';

/**
 * Take one meal off the plan. No confirmation: putting it back is one tap
 * on "Add a meal", and nothing else is lost.
 */
export function RemoveMealButton({ entryId, title }: { entryId: string; title: string }) {
  const [state, action, pending] = useActionState(removeMealAction, idle);
  return (
    <form action={action} className="plan-remove">
      <input type="hidden" name="entry_id" value={entryId} />
      <button type="submit" className="btn btn-secondary" disabled={pending}>
        Remove<span className="visually-hidden"> {title}</span>
      </button>
      {state.status === 'error' ? (
        <p role="alert" className="error">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
