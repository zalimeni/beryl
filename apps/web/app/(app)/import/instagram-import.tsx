'use client';

import { pickCollection } from '@beryl/core';
import Link from 'next/link';
import { useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { CookPicture } from '../../../components/ui/logo';
import { Notice } from '../../../components/ui/notice';
import { carryOnText, describeFailReason } from '../../../lib/instagram/messages';
import { runCollection } from '../../../lib/instagram/loop';
import { describeExportFailure, readInstagramExportFile } from '../../../lib/instagram/read-export';
import {
  chosenLinks,
  closeReview,
  mergeReview,
  summaryLines,
  type Choice,
} from '../../../lib/instagram/review';
import { type AskedPost, type RunReport } from '../../../lib/instagram/run';
import { ReportImportButton } from '../../../components/feedback-button';
import { toFixHref } from '../../../lib/nav/redirects';
import { keepScreenAwake } from '../../../lib/paprika/wake-lock';
import { importInstagramPostsAction } from './instagram-actions';

type View =
  | { kind: 'idle'; error: string | null; names: string[] }
  | { kind: 'running'; reached: number; total: number }
  | { kind: 'finished'; report: RunReport };

const STOPPED_MESSAGE =
  'Not to worry. The import stopped part way. What came across is kept. Run it again.';

const noopSubscribe = () => () => undefined;

/** A post link that opens Instagram in a new tab. The link was checked on the server. */
function PostLink({ url }: { url: string }) {
  return (
    <a href={url} target="_blank" rel="noopener noreferrer">
      {url.replace('https://www.', '')}
    </a>
  );
}

function Report({
  report,
  choices,
  applying,
  onChoices,
  onApply,
  onAgain,
}: {
  report: RunReport;
  choices: Record<string, Choice>;
  applying: boolean;
  onChoices: (choices: Record<string, Choice>) => void;
  onApply: () => void;
  onAgain: () => void;
}) {
  const { imported, noRecipe, noRecipeByMessage, failed, unread, asked, nextStart, total } = report;
  return (
    <Notice role="status">
      <div className="paprika-summary">
        <div className="cook-row cook-result">
          {failed.length > 0 ? (
            <CookPicture pose="worried" size={72} />
          ) : imported.length + report.replaced > 0 ? (
            <CookPicture pose="thumbs-up" size={72} />
          ) : null}
          <h3>{imported.length + report.replaced > 0 ? 'There we are.' : 'All read.'}</h3>
        </div>
        {nextStart !== null ? <p>{carryOnText(nextStart, total)}</p> : null}
        <ul>
          {summaryLines(report).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>

        {asked.length > 0 ? (
          <ReviewEdited
            asked={asked}
            choices={choices}
            applying={applying}
            onChange={onChoices}
            onApply={onApply}
          />
        ) : null}

        <h4>{`New (${imported.length})`}</h4>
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
                    {noRecipeByMessage.includes(url)
                      ? ` ${describeFailReason('recipe-by-message')}`
                      : null}
                  </li>
                ))}
              </ul>
            </div>
          </details>
        ) : (
          <p className="hint">None.</p>
        )}

        {unread.length > 0 ? (
          <>
            <h4>{`Saved, but not read again (${unread.length})`}</h4>
            <details className="disclosure">
              <summary>Show posts</summary>
              <div className="disclosure-body">
                <p>These recipes are as they were.</p>
                <ul>
                  {unread.map((post) => (
                    <li key={post.url}>
                      <PostLink url={post.url} /> {describeFailReason(post.reason)}
                    </li>
                  ))}
                </ul>
              </div>
            </details>
          </>
        ) : null}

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
              <Link href={toFixHref()}>Go to To fix</Link> to see these again later.
            </p>
            <p>
              <ReportImportButton recipeId={null} label="Report these failed imports" />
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

/**
 * The review step: edited recipes the collection listed again. Each is kept
 * unless the person chooses Replace. "Replace all" and "Keep all" set every row.
 */
function ReviewEdited({
  asked,
  choices,
  applying,
  onChange,
  onApply,
}: {
  asked: AskedPost[];
  choices: Record<string, Choice>;
  applying: boolean;
  onChange: (choices: Record<string, Choice>) => void;
  onApply: () => void;
}) {
  const choiceOf = (post: AskedPost): Choice => choices[post.recipeId] ?? 'keep';
  const setAll = (choice: Choice) =>
    onChange(Object.fromEntries(asked.map((post) => [post.recipeId, choice])));
  const replacing = asked.filter((post) => choiceOf(post) === 'replace').length;

  return (
    <section className="paprika-review" aria-labelledby="instagram-review-heading">
      <h4 id="instagram-review-heading">Recipes you have edited</h4>
      <p>
        {asked.length === 1 ? 'This recipe is' : 'These recipes are'} in the collection and already
        saved, and you have changed {asked.length === 1 ? 'it' : 'them'} since. Replacing one swaps
        in the post&rsquo;s title, source, ingredients and method. Your notes, status, tags, and
        picture stay either way.
      </p>
      <div className="form-actions">
        <button
          type="button"
          className="btn btn-secondary"
          disabled={applying}
          onClick={() => setAll('replace')}
        >
          Replace all
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={applying}
          onClick={() => setAll('keep')}
        >
          Keep all
        </button>
      </div>
      <ul className="paprika-review-list">
        {asked.map((post) => (
          <li key={post.recipeId}>
            <fieldset disabled={applying}>
              <legend>
                <Link href={`/recipes/${post.recipeId}`}>{post.title}</Link>
              </legend>
              <div className="choices">
                <label className="check">
                  <input
                    type="radio"
                    name={`review-${post.recipeId}`}
                    checked={choiceOf(post) === 'replace'}
                    onChange={() => onChange({ ...choices, [post.recipeId]: 'replace' })}
                  />
                  <span>Replace</span>
                </label>
                <label className="check">
                  <input
                    type="radio"
                    name={`review-${post.recipeId}`}
                    checked={choiceOf(post) === 'keep'}
                    onChange={() => onChange({ ...choices, [post.recipeId]: 'keep' })}
                  />
                  <span>Keep mine</span>
                </label>
              </div>
            </fieldset>
          </li>
        ))}
      </ul>
      <div className="form-actions">
        <button type="button" className="btn btn-primary" disabled={applying} onClick={onApply}>
          {applying
            ? 'Replacing…'
            : replacing === 0
              ? 'Keep all and finish'
              : `Replace ${replacing} and finish`}
        </button>
      </div>
    </section>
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
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [applying, setApplying] = useState(false);
  const [note, setNote] = useState<string | null>(null);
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

    const links = pick.posts.map((post) => post.url);
    const runId = crypto.randomUUID();
    setView({ kind: 'running', reached: first, total: links.length });
    const stopAwake = keepScreenAwake();
    try {
      const result = await runCollection({
        first,
        total: links.length,
        call: (at) => importInstagramPostsAction({ links, start: at, runId }),
        wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
        onProgress: (reached, total) => setView({ kind: 'running', reached, total }),
      });
      if (result.report === null) {
        setStart(result.stoppedAt === null ? 1 : result.stoppedAt + 1);
        return setView({
          kind: 'idle',
          error: result.message ?? STOPPED_MESSAGE,
          names: [],
        });
      }
      // The report says where to carry on. When the loop stopped early, that is the post it stopped at.
      const report: RunReport = { ...result.report, nextStart: result.stoppedAt };
      setStart(report.nextStart !== null ? report.nextStart + 1 : 1);
      setChoices({});
      setView({ kind: 'finished', report });
    } finally {
      stopAwake();
    }
  }

  /** Send the posts the person chose to replace, until every one is read. */
  async function applyChoices(report: RunReport) {
    const links = chosenLinks(report.asked, choices);
    if (links.length === 0) return setView({ kind: 'finished', report: closeReview(report) });
    setApplying(true);
    const stopAwake = keepScreenAwake();
    let merged = closeReview(report);
    setNote(null);
    try {
      const runId = crypto.randomUUID();
      const result = await runCollection({
        first: 0,
        total: links.length,
        call: (at) => importInstagramPostsAction({ links, start: at, replaceEdited: true, runId }),
        wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      });
      if (result.report !== null) merged = mergeReview(merged, result.report);
      if (result.stoppedAt !== null) {
        setNote(
          'Not to worry. The replacing stopped part way. What came across is kept, and the rest are as they were. Choose Replace again for those.',
        );
      }
    } catch {
      console.error('instagram review pass failed');
    } finally {
      stopAwake();
      setApplying(false);
    }
    setView({ kind: 'finished', report: merged });
  }

  if (view.kind === 'running') {
    return (
      <div className="paprika-progress">
        <p role="status" aria-live="polite">
          {`Read ${view.reached} of ${view.total}`}
        </p>
        <p className="hint">
          We read one post at a time, so this takes a few minutes for a long collection. Keep this
          page open.
        </p>
      </div>
    );
  }

  if (view.kind === 'finished') {
    return (
      <>
        {note !== null ? (
          <p className="error" role="alert">
            {note}
          </p>
        ) : null}
        <Report
          report={view.report}
          choices={choices}
          applying={applying}
          onChoices={setChoices}
          onApply={() => void applyChoices(view.report)}
          onAgain={() => setView({ kind: 'idle', error: null, names: [] })}
        />
      </>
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
