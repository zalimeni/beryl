'use client';

import { useActionState } from 'react';
import { idle } from '../../../../lib/forms';
import type { FeedbackStatus } from '../../../../lib/feedback/validate';
import { triageFeedback } from './actions';

/**
 * Triage one item: mark it triaged, dismissed, or new again, and record the
 * issue made from it. Which button is pressed decides what is saved.
 */
export function TriageForm(props: {
  id: string;
  status: FeedbackStatus;
  issueNumber: number | null;
}) {
  const [state, action, pending] = useActionState(triageFeedback, idle);
  const inputId = `feedback-issue-${props.id}`;
  return (
    <form action={action} className="stack">
      <input type="hidden" name="id" value={props.id} />
      <div className="field">
        <label htmlFor={inputId}>Issue number</label>
        <div className="inline">
          <input
            id={inputId}
            name="issue_number"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            defaultValue={props.issueNumber ?? ''}
            placeholder="For example, 42"
          />
          <button
            type="submit"
            name="intent"
            value="issue"
            className="btn btn-secondary"
            disabled={pending}
          >
            Save issue number
          </button>
        </div>
      </div>
      <div className="item-actions">
        {props.status !== 'triaged' ? (
          <button
            type="submit"
            name="intent"
            value="triaged"
            className="btn btn-primary"
            disabled={pending}
          >
            Mark triaged
          </button>
        ) : null}
        {props.status !== 'dismissed' ? (
          <button
            type="submit"
            name="intent"
            value="dismissed"
            className="btn btn-secondary"
            disabled={pending}
          >
            Dismiss
          </button>
        ) : null}
        {props.status !== 'new' ? (
          <button
            type="submit"
            name="intent"
            value="new"
            className="btn btn-secondary"
            disabled={pending}
          >
            Mark new
          </button>
        ) : null}
      </div>
      {state.status === 'idle' ? null : (
        <p className={state.status} role={state.status === 'error' ? 'alert' : 'status'}>
          {state.message}
        </p>
      )}
    </form>
  );
}
