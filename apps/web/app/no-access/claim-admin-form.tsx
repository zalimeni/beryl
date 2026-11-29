'use client';

import { useActionState, useEffect, useRef } from 'react';
import { idle } from '../../lib/forms';
import { claimAdmin } from './actions';

export function ClaimAdminForm() {
  const [state, action, pending] = useActionState(claimAdmin, idle);
  const zoneRef = useRef<HTMLInputElement>(null);

  // Send the browser's time zone with the claim. The server checks it.
  useEffect(() => {
    if (zoneRef.current) {
      zoneRef.current.value = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
    }
  }, []);

  return (
    <form action={action} className="stack">
      <input ref={zoneRef} type="hidden" name="timezone" defaultValue="" />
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
