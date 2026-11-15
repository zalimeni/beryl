'use client';

import { useActionState } from 'react';
import { idle } from '../../../../lib/forms';
import { resolveItemAction } from './actions';

/** The "Resolve" button for one open item. */
export function ResolveItemForm({ itemId }: { itemId: string }) {
  const [state, action, pending] = useActionState(resolveItemAction, idle);
  return (
    <form action={action}>
      <input type="hidden" name="id" value={itemId} />
      <button type="submit" className="btn btn-secondary" disabled={pending}>
        Resolve
      </button>
      {state.status === 'error' ? (
        <p className="error" role="alert">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
