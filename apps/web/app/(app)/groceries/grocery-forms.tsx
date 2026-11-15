'use client';

import { useActionState, useEffect, useRef } from 'react';
import { idle, type FormState } from '../../../lib/forms';
import { queueItem, removeQueued } from './actions';

function Message({ state, id }: { state: FormState; id: string }) {
  if (state.status === 'idle') return null;
  return (
    <p id={id} className={state.status} role={state.status === 'error' ? 'alert' : 'status'}>
      {state.message}
    </p>
  );
}

export function QueueItemForm() {
  const [state, action, pending] = useActionState(queueItem, idle);
  const input = useRef<HTMLInputElement>(null);

  // Clear the field after a success, ready for the next item.
  useEffect(() => {
    if (state.status === 'success' && input.current) input.current.value = '';
  }, [state]);

  return (
    <form action={action} className="inline">
      <label htmlFor="queue-title" className="visually-hidden">
        Item
      </label>
      <input
        ref={input}
        id="queue-title"
        name="title"
        type="text"
        maxLength={200}
        autoComplete="off"
        placeholder="For example, rice"
        required
      />
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? 'Adding…' : 'Add'}
      </button>
      <Message state={state} id="queue-message" />
    </form>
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
