'use client';

import { useState, useSyncExternalStore } from 'react';

const noSubscribe = () => () => {};
const canShare = () => typeof navigator !== 'undefined' && typeof navigator.share === 'function';

/**
 * "Send now": hands the pending lines to the "Beryl to Groceries" Shortcut
 * through the share sheet. The text is built on the server before the press,
 * because a share must start from the press itself. Without
 * `navigator.share` (desktop), the button reads "Copy for Shortcut" and
 * copies the text. With nothing pending (`count` 0, or no text) the button
 * is disabled and does nothing.
 */
export function SendNow({
  text,
  count,
  rest,
}: {
  text: string | null;
  count: number;
  rest: number;
}) {
  const sharing = useSyncExternalStore(noSubscribe, canShare, () => false);
  const [note, setNote] = useState<string | null>(null);
  const disabled = text === null || count === 0;

  const share = async () => {
    if (text === null || disabled) return;
    setNote(null);
    try {
      await navigator.share({ text });
    } catch (error) {
      // A cancelled share is not a failure.
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setNote('The share sheet would not open. Try again.');
    }
  };

  const copy = async () => {
    if (text === null || disabled) return;
    setNote(null);
    try {
      await navigator.clipboard.writeText(text);
      setNote('Copied.');
    } catch {
      setNote('Could not copy. Try again.');
    }
  };

  return (
    <div className="send-now">
      <p>
        <button
          type="button"
          className="btn btn-primary"
          aria-disabled={disabled}
          onClick={sharing ? share : copy}
        >
          {sharing ? 'Send now' : 'Copy for Shortcut'}
        </button>
      </p>
      <p className="hint">
        {disabled
          ? 'Nothing is waiting to send.'
          : 'On iPhone, pick "Beryl to Groceries" in the share sheet.'}
      </p>
      {rest > 0 ? (
        <p className="hint">
          {rest} more {rest === 1 ? 'line is' : 'lines are'} waiting. Send again once these are in
          Reminders.
        </p>
      ) : null}
      {note === null ? null : <p role="status">{note}</p>}
    </div>
  );
}
