'use client';

import {
  startTransition,
  useActionState,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { idle, type FormState } from '../../../lib/forms';
import { selectionLabel } from '../../../lib/recipes/bulk-status';
import { STATUS_LABELS } from '../../../lib/recipes/options';
import type { RecipeStatus } from '../../../lib/recipes/types';
import { setStatusesAction } from './actions';

// Status is not review: this form never marks a recipe reviewed.
// Keep is what a reviewed import most often needs, so it is the primary action.
const SECONDARY: readonly RecipeStatus[] = ['to_try', 'retired'];

function checkboxes(form: HTMLFormElement | null): HTMLInputElement[] {
  if (!form) return [];
  return [...form.querySelectorAll<HTMLInputElement>('input[type="checkbox"][name="id"]')];
}

/**
 * The list's select mode: the rows (passed as children) hold checkboxes named
 * `id`, and a sticky bar at the bottom sets the status of every ticked recipe
 * in one call. The form wraps the list in both modes, so entering select mode
 * keeps the rows and their pictures in place and only turns on the boxes and
 * adds the bar. Leaving it clears the ticks. Without JavaScript it is a plain form that posts to the
 * action. With it, the bar counts the ticks, offers "Select all shown", and
 * shows the result in place. The form clears after a change, and the list
 * refreshes on the server.
 */
export function BulkStatusForm({
  selecting,
  children,
}: {
  /** True in select mode. Off, the form is only the list's wrapper. */
  selecting: boolean;
  children: ReactNode;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(setStatusesAction, idle);
  // Null until the page runs JavaScript: then the count is not known, so the
  // buttons stay enabled and nothing is counted.
  const [count, setCount] = useState<number | null>(null);
  const [total, setTotal] = useState(0);
  // The last result is shown until the next tick, then the count takes over.
  // A tick marks the current result as dismissed.
  const [dismissed, setDismissed] = useState<FormState>(idle);
  const showResult = state.status !== 'idle' && state !== dismissed;

  function recount() {
    const boxes = checkboxes(formRef.current);
    setCount(boxes.filter((box) => box.checked).length);
    setTotal(boxes.length);
  }

  // After a change the ticks clear. After an error they stay, so the person
  // can try again.
  useEffect(() => {
    if (state.status !== 'success') return;
    for (const box of checkboxes(formRef.current)) box.checked = false;
  }, [state]);

  // Leaving select mode drops the ticks, so the next visit starts clear.
  useEffect(() => {
    if (selecting) return;
    for (const box of checkboxes(formRef.current)) box.checked = false;
    recount();
  }, [selecting]);

  // The ticks live in the page, not in React, so read them on first run,
  // after each action, and whenever the rows change (Load more, or the
  // refresh after a change).
  useEffect(() => {
    recount();
  }, [state, children]);

  function setAll(checked: boolean) {
    for (const box of checkboxes(formRef.current)) box.checked = checked;
    recount();
    setDismissed(state);
  }

  const allChecked = count !== null && total > 0 && count === total;
  const none = count === 0;
  const live =
    showResult && state.status === 'success'
      ? state.message
      : count === null
        ? ''
        : selectionLabel(count);

  return (
    <form
      ref={formRef}
      action={action}
      className="bulk-form"
      aria-label={selecting ? 'Change status of selected recipes' : undefined}
      onChange={() => {
        recount();
        setDismissed(state);
      }}
      onSubmit={(event) => {
        // Send it ourselves, so React does not reset the form: after an error
        // the ticks should stay. The pressed button gives the status.
        event.preventDefault();
        const submitter = (event.nativeEvent as SubmitEvent).submitter;
        const data = new FormData(event.currentTarget, submitter);
        startTransition(() => action(data));
      }}
    >
      {children}

      {selecting ? (
        <div className="bulk-bar">
          <div className="bulk-bar-top">
            <p className="bulk-count" role="status">
              {live}
            </p>
            {count !== null && total > 0 ? (
              <button type="button" className="btn btn-link" onClick={() => setAll(!allChecked)}>
                {allChecked ? 'Clear selection' : 'Select all shown'}
              </button>
            ) : null}
          </div>
          {showResult && state.status === 'error' ? (
            <p className="error" role="alert">
              {state.message}
            </p>
          ) : null}
          <div className="bulk-bar-actions">
            <button
              type="submit"
              name="status"
              value="keep"
              className="btn btn-primary"
              disabled={pending || none}
            >
              {STATUS_LABELS.keep}
            </button>
            {SECONDARY.map((status) => (
              <button
                key={status}
                type="submit"
                name="status"
                value={status}
                className="btn btn-secondary"
                disabled={pending || none}
              >
                {status === 'retired' ? 'Retire' : STATUS_LABELS[status]}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </form>
  );
}
