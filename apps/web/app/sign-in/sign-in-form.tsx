'use client';

import { useActionState } from 'react';
import { signIn, type SignInState } from './actions';

const start: SignInState = { step: 'email' };

export function SignInForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(signIn, start);

  if (state.step === 'email') {
    return (
      <form action={action} className="stack">
        <div className="field">
          <label htmlFor="email">Email</label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            inputMode="email"
            required
            aria-describedby={state.error ? 'email-error' : undefined}
          />
        </div>
        {state.error ? (
          <p id="email-error" className="error" role="alert">
            {state.error}
          </p>
        ) : null}
        <button
          type="submit"
          name="intent"
          value="send"
          className="btn btn-primary"
          disabled={pending}
        >
          {pending ? 'Sending…' : 'Send a sign-in code'}
        </button>
      </form>
    );
  }

  return (
    <form action={action} className="stack">
      <p role="status">
        If <strong>{state.email}</strong> has access, we emailed it a sign-in code.
      </p>
      <input type="hidden" name="email" value={state.email} />
      <input type="hidden" name="next" value={next} />
      <div className="field">
        <label htmlFor="code">Code</label>
        <input
          id="code"
          name="code"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={12}
          required
          aria-describedby={state.error ? 'code-error' : undefined}
        />
      </div>
      {state.error ? (
        <p id="code-error" className="error" role="alert">
          {state.error}
        </p>
      ) : null}
      <button
        type="submit"
        name="intent"
        value="verify"
        className="btn btn-primary"
        disabled={pending}
      >
        {pending ? 'Checking…' : 'Sign in'}
      </button>
      <button
        type="submit"
        name="intent"
        value="send"
        className="btn btn-secondary"
        formNoValidate
        disabled={pending}
      >
        Send a new code
      </button>
      <button
        type="submit"
        name="intent"
        value="restart"
        className="btn btn-link"
        formNoValidate
        disabled={pending}
      >
        Use a different email
      </button>
    </form>
  );
}
