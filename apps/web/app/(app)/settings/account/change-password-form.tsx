'use client';

import { useActionState } from 'react';
import { PASSWORD_MIN_LENGTH } from '../../../../lib/auth/validate';
import { idle } from '../../../../lib/forms';
import { changePassword } from './actions';

export function ChangePasswordForm({ email }: { email: string | null }) {
  const [state, action, pending] = useActionState(changePassword, idle);
  return (
    <form action={action} className="stack">
      {/* Lets password managers save the new password with the right account. */}
      {email ? <input type="hidden" name="username" value={email} autoComplete="username" /> : null}
      <div className="field">
        <label htmlFor="new-password">New password</label>
        <input
          id="new-password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={PASSWORD_MIN_LENGTH}
          required
        />
      </div>
      <div className="field">
        <label htmlFor="confirm-password">New password again</label>
        <input
          id="confirm-password"
          name="confirm"
          type="password"
          autoComplete="new-password"
          minLength={PASSWORD_MIN_LENGTH}
          required
        />
      </div>
      {state.status === 'idle' ? null : (
        <p className={state.status} role={state.status === 'error' ? 'alert' : 'status'}>
          {state.message}
        </p>
      )}
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? 'Saving…' : 'Change password'}
      </button>
    </form>
  );
}
