'use client';

import { parseInstagramPostUrl, pickCollection } from '@beryl/core';
import Link from 'next/link';
import { useRef, useSyncExternalStore, type FormEvent } from 'react';
import { BUSY_MESSAGE, useImportRunner } from '../../../components/import-runner';
import { StoppedRun } from '../../../components/recent-runs';
import type { RecentRun, RecentRuns } from '../../../lib/import-log/progress';
import { postStep } from '../../../lib/import-log/step-client';
import { CookPicture } from '../../../components/ui/logo';
import { Notice } from '../../../components/ui/notice';
import { carryOnText, describeFailReason } from '../../../lib/instagram/messages';
import { LOST_MESSAGE, planCarryOn, withoutCarryOn } from '../../../lib/instagram/carry-on';
import { mergeRuns, runCollection } from '../../../lib/instagram/loop';
import { describeExportFailure, readInstagramExportFile } from '../../../lib/instagram/read-export';
import {
  chosenLinks,
  closeReview,
  mergeReview,
  summaryLines,
  type Choice,
} from '../../../lib/instagram/review';
import { INSTAGRAM_RUN_LIMITS, type AskedPost, type RunReport } from '../../../lib/instagram/run';
import { ReportImportButton } from '../../../components/feedback-button';
import { toFixHref } from '../../../lib/nav/redirects';
import { keepScreenAwake } from '../../../lib/paprika/wake-lock';
import type { InstagramRunResponse } from './instagram-actions';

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
  carried,
}: {
  report: RunReport;
  choices: Record<string, Choice>;
  applying: boolean;
  onChoices: (choices: Record<string, Choice>) => void;
  onApply: () => void;
  onAgain: () => void;
  carried: boolean;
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
        {carried ? (
          <p>This carried on an earlier import. The counts are for the part read this time.</p>
        ) : null}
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

/** The posts once each, by the address the server stores. */
function uniqueLinks(urls: readonly string[]): string[] {
  return [
    ...new Set(
      urls.flatMap((url) => {
        const link = parseInstagramPostUrl(url);
        return link === null ? [] : [link.url];
      }),
    ),
  ];
}

interface Drive {
  runId: string;
  links: string[];
  first: number;
  /** The report of the part already done on this screen. */
  before: RunReport | null;
  /** True when this pass reads only the rest of a run whose first part is not on screen. */
  carried: boolean;
}

export function InstagramImport({ runs }: { runs: Promise<RecentRuns> }) {
  const ready = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
  const runner = useImportRunner();
  const {
    instagram: view,
    setInstagram: setView,
    instagramStart: start,
    setInstagramStart: setStart,
    collection,
    setCollection,
    choices,
    setChoices,
    applying,
    setApplying,
    note,
    setNote,
  } = runner;
  const fileInput = useRef<HTMLInputElement>(null);

  const refuse = (error: string, names: string[] = []) => setView({ kind: 'idle', error, names });

  /** Call the server until every post is read. */
  async function drive({ runId, links, first, before, carried }: Drive) {
    const stopAwake = keepScreenAwake();
    try {
      const result = await runCollection({
        first,
        total: links.length,
        signal: runner.lifetime(),
        call: (at) =>
          postStep<InstagramRunResponse>({
            op: 'instagram',
            input: { links, start: at, runId },
          }),
        wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
        onProgress: (reached, total) => setView({ kind: 'running', reached, total }),
        onWait: () =>
          setView((current) =>
            current.kind === 'running' ? { ...current, waiting: true } : current,
          ),
      });
      if (result.stoppedAt !== null) {
        setStart(result.stoppedAt + 1);
        await postStep({ op: 'stop', runId }).catch(() => undefined);
      } else {
        setStart(1);
      }
      if (result.report === null && before === null) {
        return refuse(result.message ?? STOPPED_MESSAGE);
      }
      if (result.report === null) setNote(result.message ?? STOPPED_MESSAGE);
      // The report says where to carry on. When the loop stopped early, that is the post it stopped at.
      const merged =
        before === null || result.report === null
          ? (result.report ?? before!)
          : mergeRuns(before, result.report);
      // A carried-on pass keeps the choices already made on the review list.
      if (before === null) setChoices({});
      setView({
        kind: 'finished',
        report: { ...merged, nextStart: result.stoppedAt },
        runId,
        carried,
      });
    } finally {
      stopAwake();
      runner.changed();
    }
  }

  async function run(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const file = fileInput.current?.files?.[0];
    const name = String(form.get('collection') ?? '').trim();
    const from = Number(form.get('start') ?? '1');
    setCollection(name);
    setNote(null);
    if (!file) return refuse('Choose a file first.');
    if (name === '') return refuse('Enter a collection name.');
    if (!runner.claim()) return refuse(BUSY_MESSAGE);

    try {
      const read = await readInstagramExportFile(file).catch(() => null);
      if (read === null || !read.ok) {
        return refuse(
          read === null
            ? 'Something went wrong while reading the file.'
            : describeExportFailure(read.failure),
        );
      }
      const pick = pickCollection(read.collections, name);
      if (!pick.ok) {
        return refuse(
          pick.names.length > 0
            ? `No saved collection named "${name}". These are the collections in the file:`
            : 'The file has no saved collections.',
          pick.names,
        );
      }
      const links = uniqueLinks(pick.posts.map((post) => post.url));
      if (links.length === 0) return refuse('That collection has no posts in it.');
      if (links.length > INSTAGRAM_RUN_LIMITS.links) {
        return refuse('That collection has too many posts to read.');
      }
      const first = Number.isInteger(from) && from >= 1 && from <= links.length ? from - 1 : 0;

      const runId = crypto.randomUUID();
      setView({ kind: 'running', reached: first, total: links.length });
      runner.track(runId);
      // Progress is a help. The import goes ahead if it cannot be noted.
      await postStep({
        op: 'start',
        runId,
        source: 'instagram',
        total: links.length,
        done: first,
        fileSize: null,
        links,
      }).catch(() => undefined);
      await drive({ runId, links, first, before: null, carried: false });
    } finally {
      runner.release();
    }
  }

  /** Carry on a stopped run from the post addresses stored with it: no file needed. */
  async function carryOn(runId: string, before: RunReport | null, stopped?: RecentRun) {
    const carried = view.kind === 'finished' ? view.carried : before === null;
    // A failure here leaves the summary and its review list on screen.
    const shown = view.kind === 'finished' ? view : null;
    const fail = (message: string, lost = false) => {
      if (shown === null) return refuse(message);
      setNote(message);
      setView(lost ? withoutCarryOn(shown) : shown);
    };
    if (!runner.claim()) return fail(BUSY_MESSAGE);
    setNote(null);
    try {
      setView({
        kind: 'running',
        reached: before?.nextStart ?? stopped?.done ?? 0,
        total: before?.total ?? stopped?.total ?? 0,
      });
      // The stored run knows how far it got. A report on this screen may be behind it.
      const plan = await planCarryOn(
        {
          links: async () =>
            (await postStep<{ links: string[] | null }>({ op: 'links', runId })).links,
          start: (total, done) =>
            postStep({
              op: 'start',
              runId,
              source: 'instagram',
              total,
              done,
              fileSize: null,
              links: null,
            }),
        },
        Math.max(before?.nextStart ?? 0, stopped?.done ?? 0),
      );
      if (plan.kind === 'failed') {
        return fail(plan.lost ? LOST_MESSAGE : STOPPED_MESSAGE, plan.lost);
      }
      const { links, first } = plan;
      setView({ kind: 'running', reached: first, total: links.length });
      runner.track(runId);
      await drive({ runId, links, first, before, carried });
    } catch {
      fail(STOPPED_MESSAGE);
    } finally {
      runner.release();
    }
  }

  /** Send the posts the person chose to replace, until every one is read. */
  async function applyChoices(report: RunReport, runId: string | null, carried: boolean) {
    const links = chosenLinks(report.asked, choices);
    const closed = closeReview(report);
    if (links.length === 0) return setView({ kind: 'finished', report: closed, runId, carried });
    if (!runner.claim()) return setNote(BUSY_MESSAGE);
    setApplying(true);
    const stopAwake = keepScreenAwake();
    let merged = closed;
    setNote(null);
    try {
      const reviewId = crypto.randomUUID();
      const result = await runCollection({
        first: 0,
        total: links.length,
        signal: runner.lifetime(),
        call: (at) =>
          postStep<InstagramRunResponse>({
            op: 'instagram',
            input: { links, start: at, replaceEdited: true, runId: reviewId },
          }),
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
      runner.release();
      runner.changed();
    }
    setView({ kind: 'finished', report: merged, runId, carried });
  }

  if (view.kind === 'running') {
    return (
      <div className="paprika-progress">
        <p role="status" aria-live="polite">
          {`Read ${view.reached} of ${view.total}`}
          {view.waiting
            ? '. An earlier import step is still finishing, so we are waiting for it.'
            : ''}
        </p>
        <progress
          className="import-bar"
          max={view.total}
          value={view.reached}
          aria-label="Import progress"
        />
        <p className="hint">
          We read one post at a time, so this takes a few minutes for a long collection. You can use
          the rest of Beryl while it runs. Keep the app open: if it closes, the import stops and you
          can carry it on later.
        </p>
      </div>
    );
  }

  if (view.kind === 'finished') {
    const { report, runId, carried } = view;
    return (
      <>
        {note !== null ? (
          <p className="error" role="alert">
            {note}
          </p>
        ) : null}
        <Report
          report={report}
          choices={choices}
          applying={applying}
          onChoices={setChoices}
          onApply={() => void applyChoices(report, runId, carried)}
          carried={carried}
          onAgain={() => {
            if (report.nextStart !== null && runId !== null) void carryOn(runId, report);
            else setView({ kind: 'idle', error: null, names: [] });
          }}
        />
      </>
    );
  }

  return (
    <form className="paprika-import form" onSubmit={run} noValidate>
      <StoppedRun runs={runs} source="instagram">
        {(stopped) => (
          <Notice role="status">
            <p>{`Not to worry. An import stopped after ${stopped.done} of ${stopped.total} posts. What came across is kept.`}</p>
            <div className="form-actions">
              <button
                type="button"
                className="btn btn-primary"
                disabled={!ready}
                onClick={() => void carryOn(stopped.id, null, stopped)}
              >
                Carry on
              </button>
            </div>
          </Notice>
        )}
      </StoppedRun>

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
