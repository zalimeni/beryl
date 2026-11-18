'use client';

import { useActionState } from 'react';
import { idle } from '../../../lib/forms';
import { clearDraft } from '../../../lib/recipes/draft';
import { deleteRecipeAction } from './actions';

/**
 * Delete needs two steps. The first opens the panel and explains what will
 * happen. The second, the red button inside it, deletes. It works without
 * JavaScript because the panel is a plain disclosure.
 */
export function DeleteRecipeForm({ recipeId, title }: { recipeId: string; title: string }) {
  const [state, action, pending] = useActionState(deleteRecipeAction, idle);
  // The recipe is going, so its unsaved edits are not worth offering again.
  const clearRecipeDraft = () => {
    try {
      clearDraft(window.localStorage, recipeId);
    } catch {
      // localStorage itself is blocked, so no draft was kept.
    }
  };
  return (
    <details className="disclosure danger-zone" open={state.status === 'error' ? true : undefined}>
      <summary>Delete this recipe</summary>
      <div className="disclosure-body">
        <p>
          This deletes &ldquo;{title}&rdquo; and its ingredient lines for good. You cannot undo it.
          To hide a recipe you no longer cook, set its status to Retired instead.
        </p>
        <form action={action} onSubmit={clearRecipeDraft}>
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
