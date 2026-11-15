'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { idle } from '../../../lib/forms';
import { confirmEmail } from './actions';

export function ConfirmForm(props: { tokenHash: string; type: string; next: string }) {
  const [state, action, pending] = useActionState(confirmEmail, idle);
  return (
    <form action={action} className="stack">
      <input type="hidden" name="tokenHash" value={props.tokenHash} />
      <input type="hidden" name="type" value={props.type} />
      <input type="hidden" name="next" value={props.next} />
      {state.status === 'error' ? (
        <>
          <p className="error" role="alert">
            {state.message}
          </p>
          <p>
            <Link href="/sign-in" className="link-block">
              Go to sign in
            </Link>
          </p>
        </>
      ) : (
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? 'Signing in…' : 'Continue'}
        </button>
      )}
    </form>
  );
}
