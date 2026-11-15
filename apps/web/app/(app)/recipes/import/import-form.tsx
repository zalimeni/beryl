'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { Notice } from '../../../../components/ui/notice';
import { TIMES_REMINDER } from '../../../../lib/recipes/import/messages';
import { idleImportForm } from '../../../../lib/recipes/import/state';
import { RecipeForm } from '../recipe-form';
import { importRecipeAction } from './actions';

export function ImportForm() {
  const [state, action, pending] = useActionState(importRecipeAction, idleImportForm);
  const typed = state.status === 'idle' ? '' : state.url;

  return (
    <>
      <form action={action} className="import-form form" noValidate>
        {state.status === 'error' ? (
          <p id="url-error" role="alert" className="error">
            {state.message}
          </p>
        ) : null}

        <div className="field">
          <label htmlFor="url">Recipe web address</label>
          <input
            id="url"
            name="url"
            type="url"
            inputMode="url"
            defaultValue={typed}
            required
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder="https://"
            aria-invalid={state.status === 'error' ? true : undefined}
            aria-describedby={state.status === 'error' ? 'url-error url-hint' : 'url-hint'}
          />
          <p id="url-hint" className="hint">
            Paste the address of a recipe page. We read the recipe data the page shares. Nothing is
            saved until you save it in the editor.
          </p>
        </div>

        <div className="form-actions">
          <button type="submit" className="btn btn-primary" disabled={pending}>
            {pending ? 'Reading…' : 'Read recipe'}
          </button>
          <Link href="/recipes" className="btn btn-secondary">
            Cancel
          </Link>
        </div>

        {state.status === 'error' && state.noRecipe ? (
          <p>
            <Link href="/recipes/new" className="link-block">
              Add the recipe by hand
            </Link>
          </p>
        ) : null}
      </form>

      {state.status === 'ready' ? (
        <section aria-labelledby="review-heading" className="import-review">
          <h2 id="review-heading">Review the recipe</h2>

          <Notice role="status">
            <p>
              Read from {state.host}. <strong>Nothing is saved yet.</strong> Check every field, then
              save.
            </p>
            <p>{TIMES_REMINDER}</p>
            {state.warnings.length > 0 ? (
              <ul>
                {state.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            ) : null}
          </Notice>

          {state.duplicates.length > 0 ? (
            <Notice role="status">
              <p>
                {state.duplicates.length === 1
                  ? 'A recipe with this source address is already saved:'
                  : 'Recipes with this source address are already saved:'}
              </p>
              <ul>
                {state.duplicates.map((duplicate) => (
                  <li key={duplicate.id}>
                    <Link href={`/recipes/${duplicate.id}`}>{duplicate.title}</Link>
                  </li>
                ))}
              </ul>
              <p>You can still save this one.</p>
            </Notice>
          ) : null}

          <RecipeForm
            key={state.attempt}
            recipeId={null}
            initialValues={state.values}
            cancelHref="/recipes"
          />
        </section>
      ) : null}
    </>
  );
}
