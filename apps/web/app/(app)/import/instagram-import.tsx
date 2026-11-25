'use client';

import { pickCollection } from '@beryl/core';
import Link from 'next/link';
import { useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { CookPicture } from '../../../components/ui/logo';
import { Notice } from '../../../components/ui/notice';
import { carryOnText, describeFailReason } from '../../../lib/instagram/messages';
import { describeExportFailure, readInstagramExportFile } from '../../../lib/instagram/read-export';
import { INSTAGRAM_RUN_LIMITS, type RunReport } from '../../../lib/instagram/run';
import { TO_FIX_ID } from '../../../lib/nav/redirects';
import { keepScreenAwake } from '../../../lib/paprika/wake-lock';
import { importInstagramPostsAction } from './instagram-actions';

type View =
  | { kind: 'idle'; error: string | null; names: string[] }
  | { kind: 'running'; count: number }
  | { kind: 'finished'; report: RunReport };

const noopSubscribe = () => () => undefined;

/** A post link that opens Instagram in a new tab. The link was checked on the server. */
function PostLink({ url }: { url: string }) {
  return (
    <a href={url} target="_blank" rel="noopener noreferrer">
      {url.replace('https://www.', '')}
    </a>
  );
}

function Report({ report, onAgain }: { report: RunReport; onAgain: () => void }) {
  const { imported, noRecipe, failed, alreadyImported, nextStart, total } = report;
  return (
    <Notice role="status">
      <div className="paprika-summary">
        <div className="cook-row cook-result">
          {failed.length > 0 ? (
            <CookPicture pose="worried" size={72} />
          ) : imported.length > 0 ? (
            <CookPicture pose="thumbs-up" size={72} />
          ) : null}
          <h3>{imported.length > 0 ? 'There we are.' : 'All read.'}</h3>
        </div>
        {nextStart !== null ? <p>{carryOnText(nextStart, total)}</p> : null}
        {alreadyImported > 0 ? (
          <p>{`${alreadyImported} already in the book, so skipped.`}</p>
        ) : null}

        <h4>{`Imported (${imported.length})`}</h4>
        {imported.length > 0 ? (
          <ul>
            {imported.map((post) => (
              <li key={post.url}>
                <Link href={`/recipes/${post.id}`}>{post.title}</Link>
                {post.from === 'linked-page' ? ' (imported from a linked page)' : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="hint">None this time.</p>
        )}

        <h4>{`No recipe found (${noRecipe.length})`}</h4>
        {noRecipe.length > 0 ? (
          <details className="disclosure">
            <summary>Show posts</summary>
            <div className="disclosure-body">
              <ul>
                {noRecipe.map((url) => (
                  <li key={url}>
                    <PostLink url={url} />
                  </li>
                ))}
              </ul>
            </div>
          </details>
        ) : (
          <p className="hint">None.</p>
        )}

        <h4>{`Failed (${failed.length})`}</h4>
        {failed.length > 0 ? (
          <>
            <ul>
              {failed.map((post) => (
                <li key={post.url}>
                  <PostLink url={post.url} /> {describeFailReason(post.reason)}
                </li>
              ))}
            </ul>
            <p>
              <Link href={`/import#${TO_FIX_ID}`}>Go to To fix</Link> to see these again later.
            </p>
          </>
        ) : (
          <p className="hint">None.</p>
        )}

        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onAgain}>
            {nextStart !== null ? 'Carry on' : 'Import another collection'}
          </button>
        </div>
      </div>
    </Notice>
  );
}

export function InstagramImport() {
  const ready = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
  const [view, setView] = useState<View>({ kind: 'idle', error: null, names: [] });
  const [start, setStart] = useState(1);
  const [collection, setCollection] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  async function run(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const file = fileInput.current?.files?.[0];
    const name = String(form.get('collection') ?? '').trim();
    const from = Number(form.get('start') ?? '1');
    setCollection(name);
    if (!file) return setView({ kind: 'idle', error: 'Choose a file first.', names: [] });
    if (name === '') return setView({ kind: 'idle', error: 'Enter a collection name.', names: [] });

    const read = await readInstagramExportFile(file).catch(() => null);
    if (read === null || !read.ok) {
      const error =
        read === null
          ? 'Something went wrong while reading the file.'
          : describeExportFailure(read.failure);
      return setView({ kind: 'idle', error, names: [] });
    }
    const pick = pickCollection(read.collections, name);
    if (!pick.ok) {
      return setView({
        kind: 'idle',
        error:
          pick.names.length > 0
            ? `No saved collection named "${name}". These are the collections in the file:`
            : 'The file has no saved collections.',
        names: pick.names,
      });
    }
    if (pick.posts.length === 0) {
      return setView({ kind: 'idle', error: 'That collection has no posts in it.', names: [] });
    }
    const first = Number.isInteger(from) && from >= 1 && from <= pick.posts.length ? from - 1 : 0;

    setView({ kind: 'running', count: pick.posts.length - first });
    const stopAwake = keepScreenAwake();
    try {
      const response = await importInstagramPostsAction({
        links: pick.posts.map((post) => post.url),
        start: first,
      });
      if (!response.ok) return setView({ kind: 'idle', error: response.message, names: [] });
      setStart(response.report.nextStart !== null ? response.report.nextStart + 1 : 1);
      setView({ kind: 'finished', report: response.report });
    } catch {
      setView({
        kind: 'idle',
        error: 'Not to worry. The import stopped part way. What came across is kept. Run it again.',
        names: [],
      });
    } finally {
      stopAwake();
    }
  }

  if (view.kind === 'running') {
    return (
      <div className="paprika-progress">
        <p role="status" aria-live="polite">
          {`Reading up to ${Math.min(view.count, INSTAGRAM_RUN_LIMITS.postsPerRun)} posts`}
        </p>
        <p className="hint">
          We read one post at a time, so this takes a minute or two. Keep this page open.
        </p>
      </div>
    );
  }

  if (view.kind === 'finished') {
    return (
      <Report
        report={view.report}
        onAgain={() => setView({ kind: 'idle', error: null, names: [] })}
      />
    );
  }

  return (
    <form className="paprika-import form" onSubmit={run} noValidate>
      {view.error !== null ? (
        <div id="instagram-error" role="alert" className="error">
          <p>{view.error}</p>
          {view.names.length > 0 ? (
            <ul>
              {view.names.map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <div className="field">
        <label htmlFor="instagram-file">Instagram export file</label>
        <input
          ref={fileInput}
          id="instagram-file"
          name="file"
          type="file"
          disabled={!ready}
          aria-describedby={view.error !== null ? 'instagram-error' : undefined}
        />
      </div>

      <div className="field-row">
        <div className="field">
          <label htmlFor="instagram-collection">Collection name</label>
          <input
            id="instagram-collection"
            name="collection"
            type="text"
            maxLength={100}
            autoComplete="off"
            defaultValue={collection}
            disabled={!ready}
          />
        </div>
        <div className="field">
          <label htmlFor="instagram-start">Start from post</label>
          <input
            key={start}
            id="instagram-start"
            name="start"
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            defaultValue={start}
            disabled={!ready}
          />
        </div>
      </div>

      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={!ready}>
          Import posts
        </button>
      </div>
    </form>
  );
}
