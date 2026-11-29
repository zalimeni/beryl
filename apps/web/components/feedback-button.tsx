'use client';

import { usePathname } from 'next/navigation';
import { useActionState, useState } from 'react';
import { sendFeedback } from '../app/(app)/settings/feedback/actions';
import { idle } from '../lib/forms';
import type { FeedbackKind } from '../lib/feedback/validate';
import { FEEDBACK_MAX } from '../lib/feedback/validate';
import { Sheet } from './ui/sheet';
import './feedback-button.css';

const VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? '';

/**
 * The floating "Send feedback" button, and the sheet it opens (#339). It sits
 * at the bottom right of every signed-in page, above the tab bar on a phone,
 * so it never covers the tabs or the basket count. Pages that keep their own
 * bar of actions at the bottom hide it (see `feedback-button.css`). The page
 * path and app version are added to what is sent. The sheet is a modal
 * dialog: focus moves into it, stays inside, and returns to this button when
 * it closes.
 */
export function FeedbackButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="btn btn-secondary feedback-fab"
        onClick={() => setOpen(true)}
      >
        <svg
          className="icon"
          viewBox="0 0 24 24"
          width="24"
          height="24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          focusable="false"
        >
          <path d="M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H10l-5 4v-4a1 1 0 0 1-1-1z" />
        </svg>
        <span className="feedback-fab-text">Send feedback</span>
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Send feedback">
        <FeedbackForm onDone={() => setOpen(false)} />
      </Sheet>
    </>
  );
}

/**
 * "Report this import" (#462): the feedback sheet, opened for an import
 * problem. The kind and the recipe are fixed; the person adds optional notes.
 * The data is built on the server. `recipeId` is null for an import summary,
 * which reports the most recent failed imports.
 */
export function ReportImportButton({
  recipeId,
  itemId = null,
  label = 'Report this import',
}: {
  recipeId: string | null;
  /** The failed import item to report, so only it is sent. Null for a batch report. */
  itemId?: string | null;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn btn-link" onClick={() => setOpen(true)}>
        {label}
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Report this import">
        <FeedbackForm
          kind="import_problem"
          recipeId={recipeId}
          itemId={itemId}
          onDone={() => setOpen(false)}
          intro="Something wrong with how this came in? The source and the ingredient lines are sent with your note, so the importer can be improved."
          label="Notes (optional)"
          submit="Send report"
        />
      </Sheet>
    </>
  );
}

interface FormProps {
  onDone: () => void;
  /** `general` for plain feedback. An import kind sends the data built on the server. */
  kind?: FeedbackKind;
  recipeId?: string | null;
  itemId?: string | null;
  intro?: string;
  label?: string;
  submit?: string;
  cancel?: string;
}

/** Drawn only while the sheet is open, so each opening starts with a clean form. */
export function FeedbackForm({
  onDone,
  kind = 'general',
  recipeId = null,
  itemId = null,
  intro = 'Anything not right, or missing? Tell us and we will see to it.',
  label = 'Your feedback',
  submit = 'Send',
  cancel = 'Cancel',
}: FormProps) {
  const pathname = usePathname();
  const [state, action, pending] = useActionState(sendFeedback, idle);
  const optional = kind !== 'general';

  if (state.status === 'success') {
    return (
      <>
        <p role="status">{state.message}</p>
        <button type="button" className="btn btn-primary" onClick={onDone} autoFocus>
          Close
        </button>
      </>
    );
  }

  return (
    <form action={action} className="stack">
      <p>{intro}</p>
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="recipe_id" value={recipeId ?? ''} />
      <input type="hidden" name="item_id" value={itemId ?? ''} />
      <input type="hidden" name="page_path" value={pathname} />
      <input type="hidden" name="app_version" value={VERSION} />
      <div className="field">
        <label htmlFor="feedback-body">{label}</label>
        <textarea
          id="feedback-body"
          name="body"
          rows={6}
          maxLength={FEEDBACK_MAX}
          required={!optional}
          autoFocus
          aria-describedby="feedback-hint"
        />
        <p id="feedback-hint" className="hint">
          {optional
            ? `Up to ${FEEDBACK_MAX} characters.`
            : `The page you are on is sent with it. Up to ${FEEDBACK_MAX} characters.`}
        </p>
      </div>
      {state.status === 'error' ? (
        <p className="error" role="alert">
          {state.message}
        </p>
      ) : null}
      <div className="inline">
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? 'Sending…' : submit}
        </button>
        <button type="button" className="btn btn-secondary" onClick={onDone}>
          {cancel}
        </button>
      </div>
    </form>
  );
}
