'use client';

import { useActionState } from 'react';
import { rereadTitlesAction, type RereadTitlesState } from './instagram-actions';

const idle: RereadTitlesState = { status: 'idle' };

/**
 * "Re-read titles": fixes the titles of earlier Instagram imports from the
 * saved captions. It leaves a title alone when a person has reviewed the
 * recipe or changed the title.
 */
export function RereadTitles() {
  const [state, action, pending] = useActionState(rereadTitlesAction, idle);
  return (
    <form action={action} className="reread-titles">
      <h3>Titles of earlier imports</h3>
      <p className="hint">
        Earlier imports may have taken the first line of the caption as the title. Re-read titles
        looks at the saved caption again and picks the dish name. A recipe you have reviewed, or
        whose title you changed, is left alone.
      </p>
      <div className="form-actions">
        <button type="submit" className="btn btn-secondary" disabled={pending}>
          Re-read titles
        </button>
      </div>
      {state.status === 'done' ? <p role="status">{state.message}</p> : null}
      {state.status === 'error' ? (
        <p className="error" role="alert">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
