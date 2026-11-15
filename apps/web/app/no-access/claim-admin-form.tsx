'use client';

import { useActionState } from 'react';
import { idle } from '../../lib/forms';
import { claimAdmin } from './actions';

export function ClaimAdminForm() {
  const [state, action, pending] = useActionState(claimAdmin, idle);
  return (
    <form action={action} className="stack">
      <p>
        This household has no members yet. The first person to claim admin manages everyone else.
      </p>
      {state.status === 'error' ? (
        <p className="error" role="alert">
          {state.message}
        </p>
      ) : null}
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? 'Claiming…' : 'Claim admin'}
      </button>
    </form>
  );
}
