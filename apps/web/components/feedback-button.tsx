'use client';

import { usePathname } from 'next/navigation';
import { useActionState, useState } from 'react';
import { sendFeedback } from '../app/(app)/settings/feedback/actions';
import { idle } from '../lib/forms';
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

/** Drawn only while the sheet is open, so each opening starts with a clean form. */
function FeedbackForm({ onDone }: { onDone: () => void }) {
  const pathname = usePathname();
  const [state, action, pending] = useActionState(sendFeedback, idle);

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
      <p>Anything not right, or missing? Tell us and we will see to it.</p>
      <input type="hidden" name="page_path" value={pathname} />
      <input type="hidden" name="app_version" value={VERSION} />
      <div className="field">
        <label htmlFor="feedback-body">Your feedback</label>
        <textarea
          id="feedback-body"
          name="body"
          rows={6}
          maxLength={FEEDBACK_MAX}
          required
          autoFocus
          aria-describedby="feedback-hint"
        />
        <p id="feedback-hint" className="hint">
          The page you are on is sent with it. Up to {FEEDBACK_MAX} characters.
        </p>
      </div>
      {state.status === 'error' ? (
        <p className="error" role="alert">
          {state.message}
        </p>
      ) : null}
      <div className="inline">
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? 'Sending…' : 'Send'}
        </button>
        <button type="button" className="btn btn-secondary" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}
