'use client';

import {
  startTransition,
  useActionState,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import Link from 'next/link';
import { idle } from '../../../lib/forms';
import { selectionLabel, type BulkState } from '../../../lib/recipes/bulk-status';
import { tagHref } from '../../../lib/recipes/filters';
import { STATUS_LABELS } from '../../../lib/recipes/options';
import { changeSelectedAction } from './actions';

// Neither a status nor a tag is a review: this form never marks a recipe
// reviewed. Keep is what a reviewed import most often needs, so it is the
// primary action.

function checkboxes(form: HTMLFormElement | null): HTMLInputElement[] {
  if (!form) return [];
  return [...form.querySelectorAll<HTMLInputElement>('input[type="checkbox"][name="id"]')];
}

/**
 * The list's select mode: the rows (passed as children) hold checkboxes named
 * `id`, and a sticky bar at the bottom sets the status of every ticked recipe,
 * or adds or removes a tag on them, in one call. The form wraps the list in both modes, so entering select mode
 * keeps the rows and their pictures in place and only turns on the boxes and
 * adds the bar. Leaving it clears the ticks. Without JavaScript it is a plain form that posts to the
 * action. With it, the bar counts the ticks, offers "Select all shown", and
 * shows the result in place. The form clears after a change, and the list
 * refreshes on the server.
 */
export function BulkStatusForm({
  selecting,
  tags = [],
  children,
}: {
  /** True in select mode. Off, the form is only the list's wrapper. */
  selecting: boolean;
  /** The tags in use, offered in the tag box. */
  tags?: readonly string[];
  children: ReactNode;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState<BulkState, FormData>(changeSelectedAction, idle);
  // Null until the page runs JavaScript: then the count is not known, so the
  // buttons stay enabled and nothing is counted.
  const [count, setCount] = useState<number | null>(null);
  const [total, setTotal] = useState(0);
  // The last result is shown until the next tick, then the count takes over.
  // A tick marks the current result as dismissed.
  const [dismissed, setDismissed] = useState<BulkState>(idle);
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
      aria-label={selecting ? 'Change selected recipes' : undefined}
      onChange={() => {
        recount();
        setDismissed(state);
      }}
      onSubmit={(event) => {
        // Send it ourselves, so React does not reset the form: after an error
        // the ticks should stay. The pressed button says what to change.
        event.preventDefault();
        const submitter = (event.nativeEvent as SubmitEvent).submitter;
        const data = new FormData(event.currentTarget, submitter);
        startTransition(() => action(data));
      }}
    >
      {children}

      {selecting ? (
        <div className="bulk-bar">
          {/* The first submit button is what Enter presses. Without this one,
              Enter in the tag box would press Keep. */}
          <button
            type="submit"
            name="tagAction"
            value="add"
            hidden
            tabIndex={-1}
            disabled={pending || none}
          />
          <div className="bulk-bar-top">
            <p className="bulk-count" role="status">
              {live}
              {showResult && state.status === 'success' && state.tag !== undefined ? (
                <>
                  {' '}
                  <Link href={tagHref(state.tag)} className="bulk-tag-link">
                    Show recipes tagged &ldquo;{state.tag}&rdquo;
                  </Link>
                </>
              ) : null}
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
            <button
              type="submit"
              name="status"
              value="to_try"
              className="btn btn-secondary"
              disabled={pending || none}
            >
              {STATUS_LABELS.to_try}
            </button>
            {/* A disclosure, so it opens without JavaScript too. */}
            <details className="bulk-tag">
              <summary className="btn btn-secondary">Tag</summary>
              <div className="bulk-tag-panel">
                <div className="field">
                  <label htmlFor="bulk-tag">Tag name</label>
                  <input
                    id="bulk-tag"
                    name="tag"
                    type="text"
                    list="bulk-tag-options"
                    autoComplete="off"
                    autoCapitalize="none"
                    enterKeyHint="done"
                  />
                  <datalist id="bulk-tag-options">
                    {tags.map((tag) => (
                      <option key={tag} value={tag} />
                    ))}
                  </datalist>
                </div>
                <div className="bulk-tag-actions">
                  <button
                    type="submit"
                    name="tagAction"
                    value="add"
                    className="btn btn-secondary"
                    disabled={pending || none}
                  >
                    Add tag
                  </button>
                  <button
                    type="submit"
                    name="tagAction"
                    value="remove"
                    className="btn btn-secondary"
                    disabled={pending || none}
                  >
                    Remove tag
                  </button>
                </div>
              </div>
            </details>
          </div>
        </div>
      ) : null}
    </form>
  );
}
