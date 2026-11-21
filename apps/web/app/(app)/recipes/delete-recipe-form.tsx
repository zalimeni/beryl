'use client';

import { useActionState } from 'react';
import { idle } from '../../../lib/forms';
import { deleteRecipeAction } from './actions';

/**
 * Delete needs two steps. The first opens the panel and explains what will
 * happen. The second, the red button inside it, deletes. It works without
 * JavaScript because the panel is a plain disclosure. The draft the editor
 * kept on this device is cleared by the recipe list, after the delete works.
 */
export function DeleteRecipeForm({ recipeId, title }: { recipeId: string; title: string }) {
  const [state, action, pending] = useActionState(deleteRecipeAction, idle);
  return (
    <details className="disclosure danger-zone" open={state.status === 'error' ? true : undefined}>
      <summary>Delete this recipe</summary>
      <div className="disclosure-body">
        <p>
          This deletes &ldquo;{title}&rdquo; and its ingredient lines for good. You cannot undo it.
          To hide a recipe you no longer cook, set its status to Retired instead.
        </p>
        <form action={action}>
          <input type="hidden" name="id" value={recipeId} />
          {state.status === 'error' ? (
            <p role="alert" className="error">
              {state.message}
            </p>
          ) : null}
          <button type="submit" className="btn btn-danger" disabled={pending}>
            {pending ? 'Deleting…' : 'Yes, delete this recipe'}
          </button>
        </form>
      </div>
    </details>
  );
}
