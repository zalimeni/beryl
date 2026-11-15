'use client';

import { useActionState } from 'react';
import { idle } from '../../lib/forms';
import { signInWithPassword } from './actions';

export function PasswordForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(signInWithPassword, idle);
  const error = state.status === 'error' ? state.message : null;

  return (
    <form action={action} className="stack">
      <input type="hidden" name="next" value={next} />
      <div className="field">
        <label htmlFor="password-email">Email</label>
        <input
          id="password-email"
          name="email"
          type="email"
          autoComplete="username"
          inputMode="email"
          required
        />
      </div>
      <div className="field">
        <label htmlFor="password">Password</label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          aria-describedby={error ? 'password-error' : undefined}
        />
      </div>
      {error ? (
        <p id="password-error" className="error" role="alert">
          {error}
        </p>
      ) : null}
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  );
}
