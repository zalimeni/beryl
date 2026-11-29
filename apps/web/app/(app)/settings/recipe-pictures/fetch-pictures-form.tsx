'use client';

import { useActionState } from 'react';
import { fetchPicturesAction } from './actions';
import { idleBackfill } from './state';

interface FetchPicturesFormProps {
  /** The choices for how many recipes to try in one run. */
  choices: readonly number[];
  defaultChoice: number;
}

/** What a finished run says, in plain words. */
export function summaryText(tried: number, added: number, remaining: number | null): string {
  if (tried === 0 && remaining === 0) return 'No recipes with a link and no picture are left.';
  const done = `Tried ${tried}, added ${added} ${added === 1 ? 'picture' : 'pictures'}.`;
  if (remaining === null) return `${done} Could not count how many are left. You can run it again.`;
  return remaining > 0 ? `${done} ${remaining} more to try.` : `${done} That is all of them.`;
}

export function FetchPicturesForm({ choices, defaultChoice }: FetchPicturesFormProps) {
  const [state, action, pending] = useActionState(fetchPicturesAction, idleBackfill);
  const summary = state.summary;
  return (
    <form action={action} className="fetch-pictures">
      {summary?.nextAfter ? <input type="hidden" name="after" value={summary.nextAfter} /> : null}
      <label>
        Recipes to try in one run
        <select name="limit" defaultValue={String(defaultChoice)}>
          {choices.map((choice) => (
            <option key={choice} value={choice}>
              {choice}
            </option>
          ))}
        </select>
      </label>
      {state.status === 'error' ? (
        <p role="alert" className="error">
          {state.message}
        </p>
      ) : null}
      {summary ? (
        <p role="status" className="notice">
          {summaryText(summary.tried, summary.added, summary.remaining)}
        </p>
      ) : null}
      <button type="submit" className="btn btn-secondary" disabled={pending}>
        {pending ? 'Fetching…' : summary?.nextAfter ? 'Fetch the next ones' : 'Fetch pictures'}
      </button>
    </form>
  );
}
