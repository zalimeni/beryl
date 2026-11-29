'use client';

import { useActionState, useState } from 'react';
import { idle } from '../../../../lib/forms';
import {
  keepMineAction,
  reopenItemAction,
  replaceImportedAgainAction,
  resolveItemAction,
} from './actions';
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

/** The "Reopen" button for one resolved item. */
export function ReopenItemForm({ itemId }: { itemId: string }) {
  const [state, action, pending] = useActionState(reopenItemAction, idle);
  useSuccessNotice(state);
  return (
    <form action={action}>
      <input type="hidden" name="id" value={itemId} />
      <button type="submit" className="btn btn-secondary" disabled={pending}>
        Reopen
      </button>
      {state.status === 'error' ? (
        <p className="error" role="alert">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}

/**
 * The two choices on an "Imported again; replace?" item. Keep mine is the
 * first choice and leaves the recipe as it is. Replace asks again, and says
 * what it overwrites. `canReplace` is false when the app cannot read the
 * page again (an Instagram post), and then only Keep mine is offered.
 */
export function ImportAgainForms({ itemId, canReplace }: { itemId: string; canReplace: boolean }) {
  const [keepState, keep, keeping] = useActionState(keepMineAction, idle);
  const [replaceState, replace, replacing] = useActionState(replaceImportedAgainAction, idle);
  const [confirming, setConfirming] = useState(false);
  useSuccessNotice(keepState);
  useSuccessNotice(replaceState);
  const busy = keeping || replacing;
  const error = keepState.status === 'error' ? keepState : replaceState;
  return (
    <div className="import-again">
      <form action={keep}>
        <input type="hidden" name="id" value={itemId} />
        <button type="submit" className="btn btn-primary" disabled={busy}>
          Keep mine
        </button>
      </form>
      {canReplace && !confirming ? (
        <button
          type="button"
          className="btn btn-secondary"
          disabled={busy}
          onClick={() => setConfirming(true)}
        >
          Replace
        </button>
      ) : null}
      {canReplace && confirming ? (
        <form action={replace}>
          <input type="hidden" name="id" value={itemId} />
          <p className="hint">
            This reads the page again and overwrites the title, ingredients, method, and times you
            have changed. Your notes, status, tags, and picture stay.
          </p>
          <button type="submit" className="btn btn-secondary" disabled={busy}>
            Replace with the new copy
          </button>{' '}
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy}
            onClick={() => setConfirming(false)}
          >
            Cancel
          </button>
        </form>
      ) : null}
      {!canReplace ? (
        <p className="hint">
          This is an Instagram post, so it cannot be replaced from here. Use Import, Instagram to
          read it again.
        </p>
      ) : null}
      {error.status === 'error' ? (
        <p className="error" role="alert">
          {error.message}
        </p>
      ) : null}
    </div>
  );
}
