'use client';

import { useActionState } from 'react';
import { rematchIdle } from '../../../../lib/attention/rematch';
import { rematchLinesAction } from './actions';
import { useSuccessNotice } from './notice';

/**
 * The "Match again with the catalog" button. It reads one batch of unmatched
 * lines. When more are left, the message says so and the next press carries
 * on from where this one stopped.
 */
export function RematchForm() {
  const [state, action, pending] = useActionState(rematchLinesAction, rematchIdle);
  useSuccessNotice(
    state.status === 'success' ? { status: 'success', message: state.message } : { status: 'idle' },
  );
  return (
    <form action={action} className="rematch">
      <input type="hidden" name="after" value={state.next ?? ''} />
      <button type="submit" className="btn btn-secondary" disabled={pending}>
        Match again with the catalog
      </button>
      <p className="hint">
        Reads the lines that have no ingredient again, after the catalog has grown.
      </p>
      {state.status === 'error' ? (
        <p className="error" role="alert">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
