'use client';

import { useActionState } from 'react';
import { idle } from '../../../../lib/forms';
import { makeIngredientAction } from './text-line-action';

/**
 * The end of a line that is not an ingredient: a quiet button to undo it.
 * The line is plain text, so it has no amount to scale and no fix sheet.
 */
export function TextLineUndo({ lineId, text }: { lineId: string; text: string }) {
  const [state, action, pending] = useActionState(makeIngredientAction, idle);
  return (
    <form action={action} className="text-line-undo">
      <input type="hidden" name="line" value={lineId} />
      <button
        type="submit"
        className="btn btn-secondary"
        disabled={pending}
        aria-label={`Make it an ingredient: ${text}`}
      >
        Make it an ingredient
      </button>
      {state.status === 'error' ? (
        <p className="error" role="alert">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
