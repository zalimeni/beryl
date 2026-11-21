'use client';

import Link from 'next/link';
import { useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { CookPicture } from '../../../components/ui/logo';
import { Notice } from '../../../components/ui/notice';
import { TO_FIX_ID } from '../../../lib/nav/redirects';
import { keepScreenAwake } from '../../../lib/paprika/wake-lock';
import { runPaprikaImport, type Progress } from '../../../lib/paprika/run';
import {
  headline,
  progressText,
  outcomePose,
  summaryLines,
  type Outcome,
  type Totals,
} from '../../../lib/paprika/summary';
import { importPaprikaBatchAction } from './paprika-actions';

type View =
  | { kind: 'idle'; error: string | null }
  | { kind: 'running'; progress: Progress; stopping: boolean }
  | { kind: 'finished'; outcome: Outcome; totals: Totals; message: string | null; status: Status };

type Status = 'keep' | 'to_try';

const noopSubscribe = () => () => undefined;

export function PaprikaImport() {
  // The controls wait for the page to be ready, so nothing is pressed before it can work.
  const ready = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
  const [view, setView] = useState<View>({ kind: 'idle', error: null });
  const controller = useRef<AbortController | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const file = fileInput.current?.files?.[0];
    if (!file) {
      setView({ kind: 'idle', error: 'Choose a file first.' });
      return;
    }
    const status: Status = form.get('status') === 'to_try' ? 'to_try' : 'keep';
    const abort = new AbortController();
    controller.current = abort;
    setView({ kind: 'running', progress: { phase: 'reading' }, stopping: false });
    const stopAwake = keepScreenAwake();

    try {
      const result = await runPaprikaImport({
        file,
        status,
        excludeFromFixtures: form.get('excludeFromFixtures') === 'on',
        signal: abort.signal,
        onProgress: (progress) =>
          setView((current) => (current.kind === 'running' ? { ...current, progress } : current)),
        sendBatch: (request) => importPaprikaBatchAction(request),
      });
      if (result.kind === 'refused') {
        setView({ kind: 'idle', error: result.message });
      } else {
        setView({
          kind: 'finished',
          outcome: result.outcome,
          totals: result.totals,
          message: result.message,
          status,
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
    }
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
        </p>
        {progress.phase === 'importing' ? (
          <progress max={progress.total} value={progress.done} aria-hidden="true" />
        ) : null}
        <p className="hint">
          Keep this page open. We ask your device to keep the screen on. If it sleeps anyway, run
          the import again. Recipes already saved are skipped.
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
    const { totals, outcome, message, status } = view;
    const pose = outcomePose(outcome, totals.failed);
    return (
      <Notice role="status">
        <div className="paprika-summary">
          <div className="cook-row cook-result">
            {pose ? <CookPicture pose={pose} size={72} /> : null}
            <h3>{headline(outcome)}</h3>
          </div>
          {message !== null ? <p>{message}</p> : null}
          <ul>
            {summaryLines(totals).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p>
            <Link href={`/recipes?status=${status}`}>See the recipes</Link>, newest first. Imported
            recipes are marked not yet reviewed.
          </p>
          <p>
            <Link href={`/import#${TO_FIX_ID}`}>Go to To fix</Link> for lines to check and recipes
            that did not import.
          </p>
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
