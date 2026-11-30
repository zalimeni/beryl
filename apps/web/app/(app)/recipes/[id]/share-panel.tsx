'use client';

import { useActionState, useState, useSyncExternalStore } from 'react';
import { shareIdle, shareView, type ShareState } from '../../../../lib/sharing/state';
import { shareRecipeAction, stopSharingAction } from '../actions';

/** One action for the form: the button's `intent` picks Share or Stop sharing. */
async function shareStep(previous: ShareState, formData: FormData): Promise<ShareState> {
  return formData.get('intent') === 'stop'
    ? stopSharingAction(previous, formData)
    : shareRecipeAction(previous, formData);
}

const subscribeNever = () => () => {};
const canShareNatively = () => typeof navigator !== 'undefined' && 'share' in navigator;

/**
 * Share a recipe by link: "Share", "Make a new link", and "Stop sharing". For
 * admin and editor. Only the hash of a link is stored, so a new link shows
 * once, here, with Copy and the phone's own share sheet when there is one.
 * See docs/sharing.md.
 */
export function SharePanel({ recipeId, shared }: { recipeId: string; shared: boolean }) {
  const [state, action, pending] = useActionState(shareStep, shareIdle);
  const [copied, setCopied] = useState(false);
  const nativeShare = useSyncExternalStore(subscribeNever, canShareNatively, () => false);
  const view = shareView(shared, state);

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section aria-labelledby="share-heading" className="share-panel">
      <h2 id="share-heading">Share</h2>
      {view === 'not-shared' ? (
        <p className="hint">
          Make a link to this recipe. Anyone with the link can read it, with no sign-in.
        </p>
      ) : null}
      {view === 'shared' ? (
        <p className="hint">
          This recipe is shared. Anyone with its link can read it. A link cannot be shown again, so
          make a new one to send it again.
        </p>
      ) : null}
      {state.status === 'link' ? (
        <div>
          <label htmlFor="share-link">Link to this recipe</label>
          <input id="share-link" type="text" readOnly value={state.url} onFocus={selectAll} />
          <div className="form-actions">
            <button type="button" className="btn btn-primary" onClick={() => copy(state.url)}>
              Copy link
            </button>
            {nativeShare ? (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  // A cancelled share sheet rejects. That is not an error.
                  navigator.share({ url: state.url }).catch(() => undefined);
                }}
              >
                Send link
              </button>
            ) : null}
          </div>
          <p role="status" className="hint">
            {copied ? 'Link copied.' : 'This link is shown once. Making a new link stops it.'}
          </p>
        </div>
      ) : null}
      {state.status === 'error' ? (
        <p role="alert" className="error">
          {state.message}
        </p>
      ) : null}
      {state.status === 'stopped' ? (
        <p role="status">Sharing stopped. The link no longer opens.</p>
      ) : null}

      <form action={action} className="form-actions">
        <input type="hidden" name="id" value={recipeId} />
        <button type="submit" className="btn btn-secondary" disabled={pending}>
          {view === 'not-shared' ? 'Share' : 'Make a new link'}
        </button>
        {view !== 'not-shared' ? (
          <button
            type="submit"
            name="intent"
            value="stop"
            className="btn btn-danger"
            disabled={pending}
          >
            Stop sharing
          </button>
        ) : null}
      </form>
    </section>
  );
}

function selectAll(event: React.FocusEvent<HTMLInputElement>) {
  event.currentTarget.select();
}
