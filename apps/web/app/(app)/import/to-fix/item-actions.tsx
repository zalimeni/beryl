'use client';

import { useActionState } from 'react';
import { idle } from '../../../../lib/forms';
import { resolveItemAction } from './actions';
import { useSuccessNotice } from './notice';

/** The "Resolve" button for one open item. */
export function ResolveItemForm({ itemId }: { itemId: string }) {
  const [state, action, pending] = useActionState(resolveItemAction, idle);
  useSuccessNotice(state);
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
