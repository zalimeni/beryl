'use client';

import Link from 'next/link';
import { useRef, useSyncExternalStore, type FormEvent } from 'react';
import { BUSY_MESSAGE, useImportRunner, type PaprikaFile } from '../../../components/import-runner';
import { StoppedRun } from '../../../components/recent-runs';
import type { RecentRun, RecentRuns } from '../../../lib/import-log/progress';
import { postStep } from '../../../lib/import-log/step-client';
import { CookPicture } from '../../../components/ui/logo';
import { Notice } from '../../../components/ui/notice';
import { ReportImportButton } from '../../../components/feedback-button';
import { toFixHref } from '../../../lib/nav/redirects';
import { BATCH_RECIPES } from '../../../lib/paprika/limits';
import { keepScreenAwake } from '../../../lib/paprika/wake-lock';
import {
  runPaprikaImport,
  runPaprikaReplace,
  type BatchResponse,
  type RunResult,
} from '../../../lib/paprika/run';
import { shrinkPhoto } from '../../../lib/paprika/shrink-photo';
import {
  headline,
  progressText,
  outcomePose,
  summaryLines,
  type AskedRecipe,
  type Totals,
} from '../../../lib/paprika/summary';

type Status = 'keep' | 'to_try';
type Choice = 'replace' | 'keep';

async function sendPhoto(recipeId: string, photo: { bytes: Uint8Array; type: string }) {
  const form = new FormData();
  form.set('recipeId', recipeId);
  form.set('photo', new Blob([photo.bytes as BlobPart], { type: photo.type }));
  return (await postStep<{ added: boolean }>(form)).added;
}

const noopSubscribe = () => () => undefined;

export function PaprikaImport({ runs }: { runs: Promise<RecentRuns> }) {
  // The controls wait for the page to be ready, so nothing is pressed before it can work.
  const ready = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
  const runner = useImportRunner();
  const {
    paprika: view,
    setPaprika: setView,
    paprikaChoices: choices,
    setPaprikaChoices: setChoices,
    paprikaFile: lastRun,
    paprikaAbort: controller,
  } = runner;
  // The stopped run whose "Carry on" sent the form.
  const resuming = useRef<RecentRun | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // The button that sent the form says whether to carry on a stopped run.
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const resume = submitter?.getAttribute('value') === 'carry-on' ? resuming.current : null;
    const form = new FormData(event.currentTarget);
    const file = fileInput.current?.files?.[0];
    if (!file) {
      setView({
        kind: 'idle',
        error: resume ? 'Choose the same file, then press Carry on.' : 'Choose a file first.',
      });
      return;
    }
    const status: Status = form.get('status') === 'to_try' ? 'to_try' : 'keep';
    const run: PaprikaFile = {
      file,
      status,
      excludeFromFixtures: form.get('excludeFromFixtures') === 'on',
    };
    if (!runner.claim()) {
      setView({ kind: 'idle', error: BUSY_MESSAGE });
      return;
    }
    lastRun.current = run;
    setChoices({});
    let runId: string | null = null;
    await execute(run, resume !== null, async (input) => {
      const result = await runPaprikaImport({
        ...input,
        begin: async ({ total, fileSize }) => {
          if (resume && (total !== resume.total || (resume.fileSize ?? fileSize) !== fileSize)) {
            return {
              refused:
                'That is not the file of the stopped import. Choose the same file to carry on, or press Import recipes to start afresh.',
            };
          }
          const id = resume?.id ?? crypto.randomUUID();
          const done = resume?.done ?? 0;
          runner.track(id);
          // Progress is a help. A new import goes ahead if it cannot be noted.
          const noted = await postStep<{ ok: boolean }>({
            op: 'start',
            runId: id,
            source: 'paprika',
            total,
            done,
            fileSize,
            links: null,
          }).catch(() => ({ ok: false }));
          if (resume && !noted.ok) {
            return { refused: 'We cannot carry that import on. Press Import recipes instead.' };
          }
          runId = id;
          // The last batch is sent again: a reload can lose its pictures.
          return { runId: id, done: Math.max(0, done - BATCH_RECIPES) };
        },
      });
      const unfinished = result.kind === 'finished' && result.outcome !== 'done';
      if (unfinished && runId !== null) {
        await postStep({ op: 'stop', runId }).catch(() => undefined);
      }
      return result;
    });
  }

  /** Run a pass, with the progress view, and show the summary when it ends. The place is taken. */
  async function execute(
    run: PaprikaFile,
    carried: boolean,
    pass: (input: Parameters<typeof runPaprikaImport>[0]) => Promise<RunResult>,
  ) {
    const abort = runner.newCancel();
    controller.current = abort;
    setView({ kind: 'running', progress: { phase: 'reading' }, stopping: false });
    const stopAwake = keepScreenAwake();

    try {
      const result = await pass({
        file: run.file,
        status: run.status,
        excludeFromFixtures: run.excludeFromFixtures,
        signal: abort.signal,
        onProgress: (progress) =>
          setView((current) => (current.kind === 'running' ? { ...current, progress } : current)),
        sendBatch: (request) => postStep<BatchResponse>({ op: 'paprika', input: request }),
        sendPhoto,
        shrinkPhoto,
      });
      if (result.kind === 'refused') {
        setView({ kind: 'idle', error: result.message });
      } else {
        setView({
          kind: 'finished',
          outcome: result.outcome,
          totals: result.totals,
          message: result.message,
          status: run.status,
          carried,
          asked: result.asked,
        });
      }
    } catch {
      setView({
        kind: 'idle',
        error:
          'Something went wrong while reading the file. Nothing more was sent. You can run it again.',
      });
    } finally {
      stopAwake();
      controller.current = null;
      runner.release();
      runner.changed();
    }
  }

  /** Replace the edited recipes the person chose, then show the new summary. */
  async function applyChoices(asked: AskedRecipe[], totals: Totals) {
    const run = lastRun.current;
    if (run === null) return;
    const positions = new Set(
      asked.filter((entry) => choices[entry.recipeId] === 'replace').map((entry) => entry.position),
    );
    if (positions.size === 0) {
      setView((current) => (current.kind === 'finished' ? { ...current, asked: [] } : current));
      return;
    }
    if (!runner.claim()) {
      setView((current) =>
        current.kind === 'finished' ? { ...current, message: BUSY_MESSAGE } : current,
      );
      return;
    }
    await execute(run, view.kind === 'finished' && view.carried, (input) =>
      runPaprikaReplace({ ...input, positions, totals }),
    );
  }

  function cancel() {
    controller.current?.abort();
    setView((current) => (current.kind === 'running' ? { ...current, stopping: true } : current));
  }

  if (view.kind === 'running') {
    const { progress } = view;
    const text =
      progress.phase === 'reading' ? 'Reading file' : progressText(progress.done, progress.total);
    return (
      <div className="paprika-progress">
        <p role="status" aria-live="polite">
          {view.stopping ? 'Stopping after this batch' : text}
          {!view.stopping && progress.phase === 'importing' && progress.waiting
            ? '. An earlier import step is still finishing, so we are waiting for it.'
            : ''}
        </p>
        {progress.phase === 'importing' ? (
          <progress
            className="import-bar"
            max={progress.total}
            value={progress.done}
            aria-label="Import progress"
          />
        ) : null}
        <p className="hint">
          You can use the rest of Beryl while this runs. We ask your device to keep the screen on.
          Keep the app open: if it closes, the import stops and you can carry it on later with the
          same file.
        </p>
        <div className="form-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={cancel}
            disabled={view.stopping}
          >
            {view.stopping ? 'Stopping…' : 'Cancel import'}
          </button>
        </div>
      </div>
    );
  }

  if (view.kind === 'finished') {
    const { totals, outcome, message, status, carried, asked } = view;
    const pose = outcomePose(outcome, totals.failed);
    return (
      <Notice role="status">
        <div className="paprika-summary">
          <div className="cook-row cook-result">
            {pose ? <CookPicture pose={pose} size={72} /> : null}
            <h3>{headline(outcome)}</h3>
          </div>
          {message !== null ? <p>{message}</p> : null}
          {carried ? (
            <p>This carried on an earlier import. The counts are for the part read this time.</p>
          ) : null}
          <ul>
            {summaryLines(totals).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          {asked.length > 0 ? (
            <ReviewEdited
              asked={asked}
              choices={choices}
              onChange={setChoices}
              onApply={() => void applyChoices(asked, totals)}
            />
          ) : null}
          <p>
            <Link href={`/recipes?status=${status}&sort=newest&source=paprika`}>
              See the recipes
            </Link>
            , newest first. Recipes added from the file are marked not yet reviewed.
          </p>
          <p>
            <Link href={toFixHref()}>Go to To fix</Link> for lines to check and recipes that did not
            import.
          </p>
          {totals.failed > 0 ? (
            <p>
              <ReportImportButton recipeId={null} label="Report these failed imports" />
            </p>
          ) : null}
          <div className="form-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setView({ kind: 'idle', error: null })}
            >
              Import another file
            </button>
          </div>
        </div>
      </Notice>
    );
  }

  return (
    <form className="paprika-import form" onSubmit={start} noValidate>
      <StoppedRun runs={runs} source="paprika">
        {(stopped) => (
          <Notice role="status">
            <p>{`Not to worry. An import stopped after ${stopped.done} of ${stopped.total} recipes. What came across is kept. Choose the same file below, then press Carry on.`}</p>
            <div className="form-actions">
              <button
                type="submit"
                value="carry-on"
                className="btn btn-secondary"
                disabled={!ready}
                onClick={() => (resuming.current = stopped)}
              >
                Carry on
              </button>
            </div>
          </Notice>
        )}
      </StoppedRun>

      {view.error !== null ? (
        <p id="paprika-error" role="alert" className="error">
          {view.error}
        </p>
      ) : null}

      <div className="field">
        {/* No `accept`. iOS often does not know the .paprikarecipes type and can grey the file
            out. The file is checked when it is read, and a wrong one gets a plain message. */}
        <label htmlFor="paprika-file">Paprika export file</label>
        <input
          ref={fileInput}
          id="paprika-file"
          name="file"
          type="file"
          disabled={!ready}
          aria-describedby={view.error !== null ? 'paprika-error' : undefined}
        />
      </div>

      <fieldset>
        <legend>Status for these recipes</legend>
        <div className="choices">
          <label className="check">
            <input type="radio" name="status" value="keep" defaultChecked disabled={!ready} />
            <span>Keep</span>
          </label>
          <label className="check">
            <input type="radio" name="status" value="to_try" disabled={!ready} />
            <span>To try</span>
          </label>
        </div>
      </fieldset>

      <div className="field">
        <label className="check" htmlFor="paprika-private">
          <input
            id="paprika-private"
            name="excludeFromFixtures"
            type="checkbox"
            disabled={!ready}
          />
          <span>Keep these recipes&rsquo; lines out of shared test data</span>
        </label>
      </div>

      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={!ready}>
          Import recipes
        </button>
      </div>
    </form>
  );
}

/**
 * The review step: the edited recipes the file listed again. Each is kept
 * unless the person chooses Replace. "Replace all" and "Keep all" set every row.
 */
function ReviewEdited({
  asked,
  choices,
  onChange,
  onApply,
}: {
  asked: AskedRecipe[];
  choices: Record<string, Choice>;
  onChange: (choices: Record<string, Choice>) => void;
  onApply: () => void;
}) {
  const choiceOf = (entry: AskedRecipe): Choice => choices[entry.recipeId] ?? 'keep';
  const setAll = (choice: Choice) =>
    onChange(Object.fromEntries(asked.map((entry) => [entry.recipeId, choice])));
  const replacing = asked.filter((entry) => choiceOf(entry) === 'replace').length;

  return (
    <section className="paprika-review" aria-labelledby="paprika-review-heading">
      <h4 id="paprika-review-heading">Recipes you have edited</h4>
      <p>
        {asked.length === 1 ? 'This recipe is' : 'These recipes are'} in the file and already saved,
        and you have changed {asked.length === 1 ? 'it' : 'them'} since. Replacing one swaps in the
        file&rsquo;s title, source, times, ingredients and method. Your notes, status, tags, and
        picture stay either way.
      </p>
      <div className="form-actions">
        <button type="button" className="btn btn-secondary" onClick={() => setAll('replace')}>
          Replace all
        </button>
        <button type="button" className="btn btn-secondary" onClick={() => setAll('keep')}>
          Keep all
        </button>
      </div>
      <ul className="paprika-review-list">
        {asked.map((entry) => (
          <li key={entry.recipeId}>
            <fieldset>
              <legend>
                <Link href={`/recipes/${entry.recipeId}`}>{entry.title}</Link>
              </legend>
              <div className="choices">
                <label className="check">
                  <input
                    type="radio"
                    name={`review-${entry.recipeId}`}
                    checked={choiceOf(entry) === 'replace'}
                    onChange={() => onChange({ ...choices, [entry.recipeId]: 'replace' })}
                  />
                  <span>Replace</span>
                </label>
                <label className="check">
                  <input
                    type="radio"
                    name={`review-${entry.recipeId}`}
                    checked={choiceOf(entry) === 'keep'}
                    onChange={() => onChange({ ...choices, [entry.recipeId]: 'keep' })}
                  />
                  <span>Keep mine</span>
                </label>
              </div>
            </fieldset>
          </li>
        ))}
      </ul>
      <div className="form-actions">
        <button type="button" className="btn btn-primary" onClick={onApply}>
          {replacing === 0 ? 'Keep all and finish' : `Replace ${replacing} and finish`}
        </button>
      </div>
    </section>
  );
}
