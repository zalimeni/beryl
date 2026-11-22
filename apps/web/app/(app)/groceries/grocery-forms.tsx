'use client';

import { useActionState } from 'react';
import { idle, type FormState } from '../../../lib/forms';
import { removeQueued } from './actions';

function Message({ state, id }: { state: FormState; id: string }) {
  if (state.status === 'idle') return null;
  return (
    <p id={id} className={state.status} role={state.status === 'error' ? 'alert' : 'status'}>
      {state.message}
    </p>
  );
}

export function RemoveQueuedButton({ id, title }: { id: string; title: string }) {
  const [state, action, pending] = useActionState(removeQueued, idle);
  return (
    <form action={action} className="inline">
      <input type="hidden" name="id" value={id} />
      <button
        type="submit"
        className="btn btn-secondary"
        disabled={pending}
        aria-label={`Remove ${title}`}
      >
        Remove
      </button>
      {state.status === 'error' ? <Message state={state} id={`remove-${id}`} /> : null}
    </form>
  );
}
