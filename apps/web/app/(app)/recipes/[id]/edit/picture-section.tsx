'use client';

import { startTransition, useActionState, useRef, useState, useSyncExternalStore } from 'react';
import { idle, type FormState } from '../../../../../lib/forms';
import { PICTURE_FILE_FIELD } from '../../../../../lib/recipes/images/paths';
import { RecipePicture } from '../recipe-picture';
import { fetchPictureAction, removePictureAction, uploadPictureAction } from './picture-actions';
import { SEND_LIMIT_BYTES, shrinkPicture } from './shrink-picture';

/** The page is live from the first client render, so nothing changes later. */
const noSubscription = () => () => undefined;

interface PictureSectionProps {
  recipeId: string;
  /** A short-lived signed address of the current picture, or undefined when there is none. */
  src: string | undefined;
  /** True when the recipe has a web link to fetch a picture from. */
  hasLink: boolean;
}

function Status({ state }: { state: FormState }) {
  if (state.status === 'error') {
    return (
      <p role="alert" className="error">
        {state.message}
      </p>
    );
  }
  if (state.status === 'success') {
    return (
      <p role="status" className="notice">
        {state.message}
      </p>
    );
  }
  return null;
}

/**
 * Change or remove the recipe's picture. Each button is its own form with its
 * own server action, apart from the recipe form, so changing a picture never
 * saves or loses the text being edited. Without JavaScript the remove and
 * fetch buttons still work. The phone upload shrinks the photo first, which
 * needs JavaScript. The server checks the file again.
 */
export function PictureSection({ recipeId, src, hasLink }: PictureSectionProps) {
  const [removed, removeAction, removing] = useActionState(removePictureAction, idle);
  const [fetched, fetchAction, fetching] = useActionState(fetchPictureAction, idle);
  const [uploaded, uploadAction, uploading] = useActionState(uploadPictureAction, idle);
  const [localError, setLocalError] = useState('');
  // The upload form shrinks the photo first, which needs JavaScript. Before
  // hydration, and without JavaScript, a native post would send the full file
  // and hit the 1 MB body limit, so the form is drawn only once the page is live.
  const live = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
  const fileRef = useRef<HTMLInputElement>(null);
  const busy = removing || fetching || uploading;

  async function onUpload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const chosen = fileRef.current?.files?.[0];
    setLocalError('');
    if (!chosen) {
      setLocalError('Choose a picture first.');
      return;
    }
    const toSend = await shrinkPicture(chosen);
    if (toSend.size > SEND_LIMIT_BYTES * 1.1) {
      setLocalError('That picture is too big to send. Try a smaller one.');
      return;
    }
    const data = new FormData();
    data.set('id', recipeId);
    data.set(PICTURE_FILE_FIELD, toSend, chosen.name);
    startTransition(() => uploadAction(data));
  }

  return (
    <section className="picture-section" aria-labelledby="picture-heading">
      <h2 id="picture-heading">Picture</h2>
      {src ? <RecipePicture src={src} /> : <p>This recipe has no picture.</p>}
      <Status state={removed} />
      <Status state={fetched} />
      <Status state={uploaded} />
      {localError ? (
        <p role="alert" className="error">
          {localError}
        </p>
      ) : null}
      <div className="picture-actions">
        {hasLink ? (
          <form action={fetchAction}>
            <input type="hidden" name="id" value={recipeId} />
            <button type="submit" className="btn btn-secondary" disabled={busy}>
              {fetching ? 'Fetching…' : 'Fetch picture from the link'}
            </button>
          </form>
        ) : null}
        {src ? (
          <form action={removeAction}>
            <input type="hidden" name="id" value={recipeId} />
            <button type="submit" className="btn btn-secondary" disabled={busy}>
              {removing ? 'Removing…' : 'Remove picture'}
            </button>
          </form>
        ) : null}
      </div>
      {live ? (
        <UploadForm
          recipeId={recipeId}
          fileRef={fileRef}
          busy={busy}
          uploading={uploading}
          onSubmit={(event) => {
            void onUpload(event);
          }}
        />
      ) : (
        <p>Uploading a picture needs JavaScript.</p>
      )}
    </section>
  );
}

/** The phone upload. Only drawn once the page is live: see `PictureSection`. */
export function UploadForm({
  recipeId,
  fileRef,
  busy,
  uploading,
  onSubmit,
}: {
  recipeId: string;
  fileRef: React.RefObject<HTMLInputElement | null>;
  busy: boolean;
  uploading: boolean;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <form onSubmit={onSubmit} className="picture-upload">
      <input type="hidden" name="id" value={recipeId} />
      <label>
        Upload from this device
        <input
          ref={fileRef}
          type="file"
          name={PICTURE_FILE_FIELD}
          accept="image/jpeg,image/png,image/webp"
        />
      </label>
      <button type="submit" className="btn btn-secondary" disabled={busy}>
        {uploading ? 'Uploading…' : 'Use this picture'}
      </button>
    </form>
  );
}
