'use client';

import { useActionState } from 'react';
import { idle } from '../../../lib/forms';
import { decideConsent } from './actions';

/**
 * Approve or Deny. Both post the same server action; the pressed button's
 * `decision` value picks the choice. The id is only a hint: the action
 * checks it, the session, and the request again with Supabase.
 */
export function ConsentForm({ authorizationId }: { authorizationId: string }) {
  const [state, action, pending] = useActionState(decideConsent, idle);
  return (
    <form action={action} className="stack">
      <input type="hidden" name="authorization_id" value={authorizationId} />
      {state.status === 'error' ? (
        <p className="error" role="alert">
          {state.message}
        </p>
      ) : null}
      <div className="form-actions">
        <button
          type="submit"
          name="decision"
          value="approve"
          className="btn btn-primary"
          disabled={pending}
        >
          Approve
        </button>
        <button
          type="submit"
          name="decision"
          value="deny"
          className="btn btn-secondary"
          disabled={pending}
        >
          Deny
        </button>
      </div>
    </form>
  );
}
