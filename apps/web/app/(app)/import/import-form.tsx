'use client';

import Link from 'next/link';
import { useActionState, useState, type FormEvent } from 'react';
import { useImportRunner } from '../../../components/import-runner';
import { CookPicture } from '../../../components/ui/logo';
import { Notice } from '../../../components/ui/notice';
import { PARTIAL_FLAG, TIMES_REMINDER } from '../../../lib/recipes/import/messages';
import { idleImportForm, idleReplaceForm } from '../../../lib/recipes/import/state';
import { RecipeForm } from '../recipes/recipe-form';
import { importRecipeAction, replaceRecipeAction } from './actions';
import { VOICE } from '../../../lib/voice/phrases';

interface ImportFormProps {
  /** A checked address to start the field with, such as from `?url=`. It is not sent. */
  initialUrl?: string;
}

export function ImportForm({ initialUrl = '' }: ImportFormProps) {
  // Without JavaScript the form posts to the action. With it, the read is held
  // by the layout's provider, so it is not lost when the person looks elsewhere.
  const [posted, action, posting] = useActionState(importRecipeAction, idleImportForm);
  const { link, readLink } = useImportRunner();
  const state = link.state.status === 'idle' ? posted : link.state;
  const pending = link.pending || posting;
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void readLink(String(new FormData(event.currentTarget).get('url') ?? ''));
  };
  const [replaceState, replaceAction, replacing] = useActionState(
    replaceRecipeAction,
    idleReplaceForm,
  );
  const [confirming, setConfirming] = useState<string | null>(null);
  const typed = state.status === 'idle' ? initialUrl : state.url;
  const prefilled = state.status === 'idle' && initialUrl !== '';

  return (
    <>
      <form action={action} onSubmit={submit} className="import-form form" noValidate>
        {state.status === 'error' ? (
          <div className="cook-row cook-alert">
            <CookPicture pose="worried" size={72} />
            <p id="url-error" role="alert" className="error">
              {state.message}
            </p>
          </div>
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
            aria-describedby={[
              state.status === 'error' ? 'url-error' : null,
              'url-hint',
              prefilled ? 'url-prefill' : null,
            ]
              .filter(Boolean)
              .join(' ')}
          />
          <p id="url-hint" className="hint">
            Paste the address of a recipe page. We read the recipe data the page shares. Nothing is
            saved until you save it in the editor.
          </p>
          {prefilled ? (
            <p id="url-prefill" className="hint">
              This address came from a link you opened. Check it, then press Read recipe. Nothing is
              read until you do.
            </p>
          ) : null}
        </div>

        <div className="form-actions">
          <button type="submit" className="btn btn-primary" disabled={pending}>
            {pending ? 'Reading…' : 'Read recipe'}
          </button>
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
              {VOICE.nearlyThere} Read from {state.host}. <strong>Nothing is saved yet.</strong>{' '}
              Check every field, then save.
            </p>
            {state.partial ? (
              <p>{PARTIAL_FLAG} It is saved flagged, with an item in To fix.</p>
            ) : null}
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
                  ? 'A recipe with this source address is already saved.'
                  : 'Recipes with this source address are already saved.'}{' '}
                Replace swaps in this page&rsquo;s title, source, servings, times, ingredients and
                method. Your notes, status, tags, and picture stay.
              </p>
              {replaceState.status === 'error' ? (
                <p role="alert" className="error">
                  {replaceState.message}
                </p>
              ) : null}
              <ul>
                {state.duplicates.map((duplicate) => (
                  <li key={duplicate.id}>
                    <Link href={`/recipes/${duplicate.id}`}>{duplicate.title}</Link>
                    {duplicate.edited ? ' (you have edited it)' : ' (not edited)'}
                    <form action={replaceAction} className="form-actions">
                      <input type="hidden" name="url" value={state.url} />
                      <input type="hidden" name="recipeId" value={duplicate.id} />
                      {duplicate.edited && confirming !== duplicate.id ? (
                        <>
                          <Link href={`/recipes/${duplicate.id}`} className="btn btn-primary">
                            Keep mine
                          </Link>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            onClick={() => setConfirming(duplicate.id)}
                          >
                            Replace
                          </button>
                        </>
                      ) : (
                        <>
                          {duplicate.edited ? (
                            <p>
                              You have edited this recipe. Replacing it overwrites your changes to
                              the title, source, servings, times, ingredients and method with this
                              page.
                            </p>
                          ) : null}
                          <button type="submit" className="btn btn-primary" disabled={replacing}>
                            {replacing
                              ? 'Replacing…'
                              : duplicate.edited
                                ? 'Yes, replace my edited recipe'
                                : 'Replace'}
                          </button>
                          {duplicate.edited ? (
                            <button
                              type="button"
                              className="btn btn-secondary"
                              onClick={() => setConfirming(null)}
                            >
                              Keep mine
                            </button>
                          ) : (
                            <Link href={`/recipes/${duplicate.id}`} className="btn btn-secondary">
                              Keep mine
                            </Link>
                          )}
                        </>
                      )}
                    </form>
                  </li>
                ))}
              </ul>
              <p>You can also save this one as a new recipe below.</p>
            </Notice>
          ) : null}

          <RecipeForm
            key={state.attempt}
            recipeId={null}
            initialValues={state.values}
            cancelHref="/recipes"
            incomplete={state.partial}
            imageUrl={state.imageUrl}
            importRunId={state.runId}
            sourceData={state.source}
          />
        </section>
      ) : null}
    </>
  );
}
