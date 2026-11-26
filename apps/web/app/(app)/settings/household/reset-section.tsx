'use client';

import { useActionState, useId, useRef, useState } from 'react';
import { idle } from '../../../../lib/forms';
import { isResetConfirmed, RESET_FIELD, RESET_WORD } from '../../../../lib/household/reset-input';
import { resetHouseholdAction } from './reset-actions';
import '../settings.css';

export interface ResetSectionProps {
  /** What the reset would delete, counted now. Plain lines. */
  deleted: readonly string[];
  /** What stays. */
  kept: readonly string[];
}

/**
 * The danger section on the Household page. The button opens a confirm
 * dialog that lists what goes and what stays. The red button inside stays
 * disabled until the word is typed. The server action checks the word again.
 */
export function ResetSection({ deleted, kept }: ResetSectionProps) {
  const [state, action, pending] = useActionState(resetHouseholdAction, idle);
  const [typed, setTyped] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const inputId = useId();

  return (
    <section className="reset-section" aria-labelledby={`${titleId}-section`}>
      <h2 id={`${titleId}-section`}>Reset data</h2>
      <p>Delete the household&rsquo;s recipes, plans, groceries, and related data. Admins only.</p>
      {state.status === 'success' ? (
        <p role="status" className="notice">
          {state.message}
        </p>
      ) : null}
      <button type="button" className="btn btn-danger" onClick={() => dialog.current?.showModal()}>
        Reset data
      </button>
      <dialog ref={dialog} className="reset-dialog" aria-labelledby={titleId}>
        <form action={action}>
          <h3 id={titleId}>Reset household data?</h3>
          <p>This will delete:</p>
          <ul>
            {deleted.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p>This will stay:</p>
          <ul>
            {kept.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p>You cannot undo this.</p>
          <label htmlFor={inputId}>Type {RESET_WORD} to confirm</label>
          <input
            id={inputId}
            name={RESET_FIELD}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
          />
          {state.status === 'error' ? (
            <p role="alert" className="error">
              {state.message}
            </p>
          ) : null}
          <div className="form-actions">
            <button
              type="button"
              className="btn"
              onClick={() => {
                setTyped('');
                dialog.current?.close();
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-danger"
              disabled={pending || !isResetConfirmed(typed)}
            >
              {pending ? 'Resetting…' : 'Reset data'}
            </button>
          </div>
        </form>
      </dialog>
    </section>
  );
}
