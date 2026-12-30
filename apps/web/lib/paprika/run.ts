// The browser side of a Paprika import: read the file, build batches, send
// them one at a time, and keep the totals. Everything it needs from outside
// is passed in, so it is tested with a fake server.

import { sendWhenFree } from '../import-log/step-client';
import { PaprikaReadError } from './bounded';
import { Batcher, type BatchItem } from './batch';
import { PAPRIKA_FILE_LIMITS, type PaprikaFileLimits } from './limits';
import { describeReadFailure } from './messages';
import { openPaprikaFile } from './read-file';
import {
  addBatchResult,
  emptyTotals,
  type AskedRecipe,
  type BatchOutcome,
  type Outcome,
  type Totals,
} from './summary';
import type { PaprikaPhoto } from '@beryl/core';

export interface BatchRequest {
  status: 'keep' | 'to_try';
  excludeFromFixtures: boolean;
  /** One id for every batch of this run, for the import log. */
  runId: string;
  items: BatchItem[];
}

export type BatchResponse =
  { ok: true; result: BatchOutcome } | { ok: false; message: string; busy?: true };

export type Progress =
  | { phase: 'reading' }
  /** `waiting`: the server is still on an earlier batch of this run. */
  | { phase: 'importing'; done: number; total: number; waiting?: true };

/** Photos over this size are made smaller first, to stay under a server action's size limit. */
export const PHOTO_UPLOAD_MAX_BYTES = 900_000;

export interface RunInput {
  file: Blob;
  status: 'keep' | 'to_try';
  excludeFromFixtures: boolean;
  sendBatch: (request: BatchRequest) => Promise<BatchResponse>;
  /**
   * Store a photo on a saved recipe, in a step of its own. True when it was
   * added. The server leaves a recipe that already has a picture alone.
   */
  sendPhoto?: (recipeId: string, photo: PaprikaPhoto) => Promise<boolean>;
  /** Make a large photo smaller. Null when it cannot be done. Browser only. */
  shrinkPhoto?: (photo: PaprikaPhoto) => Promise<PaprikaPhoto | null>;
  signal: AbortSignal;
  onProgress: (progress: Progress) => void;
  limits?: PaprikaFileLimits;
  /** For the wait when the server is busy. The browser's timer unless a test says. */
  wait?: (ms: number) => Promise<void>;
  /**
   * Called once the file is open, before anything is sent. It gives the run's
   * id and how many recipes an earlier try already read, or refuses the file.
   * Without it the run is new. The review pass does not call it.
   */
  begin?: (file: { total: number; fileSize: number }) => Promise<Begun>;
}

export type Begun = { runId: string; done: number } | { refused: string };

export interface ReplaceInput extends RunInput {
  /** The edited recipes the person chose to replace, by place in the file. */
  positions: ReadonlySet<number>;
  /** The totals of the first pass, which this adds to. */
  totals: Totals;
}

export type RunResult =
  | { kind: 'refused'; message: string }
  | {
      kind: 'finished';
      outcome: Outcome;
      totals: Totals;
      message: string | null;
      /** Edited recipes found again and left alone, for the review step. One per saved recipe. */
      asked: AskedRecipe[];
    };

/**
 * Run an import. Cancelling stops further batches. A batch already sent
 * still finishes on the server, and its counts are kept. A batch that fails,
 * or a file problem part way through, ends the run as "interrupted". Running
 * the same file again changes nothing that was not edited a second time.
 */
export function runPaprikaImport(input: RunInput): Promise<RunResult> {
  return walk(input, { replaceEdited: false, only: undefined, totals: null });
}

/**
 * The second pass of the review step: read the file again, only for the
 * edited recipes the person chose to replace, and replace them.
 */
export function runPaprikaReplace(input: ReplaceInput): Promise<RunResult> {
  return walk(input, { replaceEdited: true, only: input.positions, totals: input.totals });
}

interface Mode {
  replaceEdited: boolean;
  only: ReadonlySet<number> | undefined;
  totals: Totals | null;
}

async function walk(input: RunInput, mode: Mode): Promise<RunResult> {
  const { file, status, excludeFromFixtures, signal, onProgress } = input;
  onProgress({ phase: 'reading' });

  let source: Awaited<ReturnType<typeof openPaprikaFile>>;
  try {
    source = await openPaprikaFile(file, input.limits ?? PAPRIKA_FILE_LIMITS);
  } catch (error) {
    if (error instanceof PaprikaReadError) {
      return { kind: 'refused', message: describeReadFailure(error.failure) };
    }
    throw error;
  }

  let runId: string = crypto.randomUUID();
  let skip = 0;
  if (!mode.replaceEdited && input.begin) {
    const begun = await input.begin({ total: source.total, fileSize: file.size });
    if ('refused' in begun) return { kind: 'refused', message: begun.refused };
    ({ runId, done: skip } = begun);
  }
  const only =
    skip > 0
      ? new Set(Array.from({ length: source.total - skip }, (_, i) => skip + i + 1))
      : mode.only;
  const expected = mode.only?.size ?? source.total;
  let totals = mode.totals ?? { ...emptyTotals(source.total), processed: skip };
  let answered = skip;
  let outcome: Outcome = 'done';
  let message: string | null = null;
  const asked = new Map<string, AskedRecipe>();
  // Photos wait here, by place in the file, until their batch is answered.
  const photos = new Map<number, PaprikaPhoto>();
  onProgress({ phase: 'importing', done: answered, total: expected });

  const addPhotos = async (response: BatchOutcome): Promise<void> => {
    for (const target of response.photos) {
      const photo = photos.get(target.position);
      if (photo === undefined || input.sendPhoto === undefined) continue;
      let ready: PaprikaPhoto | null = photo;
      if (photo.bytes.length > PHOTO_UPLOAD_MAX_BYTES) {
        ready = input.shrinkPhoto ? await input.shrinkPhoto(photo).catch(() => null) : null;
        if (ready !== null && ready.bytes.length > PHOTO_UPLOAD_MAX_BYTES) ready = null;
      }
      let added = false;
      if (ready !== null) {
        try {
          added = await input.sendPhoto(target.recipeId, ready);
        } catch {
          added = false;
        }
      }
      totals = added
        ? { ...totals, photosAdded: totals.photosAdded + 1 }
        : { ...totals, photosFailed: totals.photosFailed + 1 };
    }
  };

  const send = async (items: BatchItem[]): Promise<boolean> => {
    let response: BatchResponse;
    try {
      response = await sendWhenFree({
        send: () => input.sendBatch({ status, excludeFromFixtures, runId, items }),
        wait: input.wait ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))),
        onWait: () =>
          onProgress({ phase: 'importing', done: answered, total: expected, waiting: true }),
        signal,
      });
    } catch {
      response = { ok: false, message: 'The connection stopped.' };
    }
    if (!response.ok) {
      for (const item of items) photos.delete(item.position);
      outcome = 'interrupted';
      message = response.message;
      return false;
    }
    answered += items.length;
    const before = totals;
    totals = addBatchResult(totals, response.result, items.length);
    if (mode.replaceEdited) {
      // A recipe replaced after the review is no longer kept as it was.
      totals = {
        ...totals,
        kept: Math.max(0, before.kept - response.result.replaced - response.result.unchanged),
      };
    }
    for (const entry of response.result.asked) {
      if (!asked.has(entry.recipeId)) asked.set(entry.recipeId, entry);
    }
    await addPhotos(response.result);
    for (const item of items) photos.delete(item.position);
    onProgress({ phase: 'importing', done: answered, total: expected });
    return true;
  };

  const batcher = new Batcher();
  try {
    for await (const entry of source.entries(only)) {
      if (signal.aborted) break;
      let item: BatchItem;
      if (entry.ok) {
        item = { position: entry.position, fields: entry.fields };
        if (mode.replaceEdited) item = { ...item, replaceEdited: true };
        if (entry.photo !== null) photos.set(entry.position, entry.photo);
      } else {
        item = { position: entry.position, readError: entry.failure };
      }
      for (const ready of batcher.add(item)) {
        if (!(await send(ready))) return finish();
      }
      if (signal.aborted) break;
    }
  } catch (error) {
    if (!(error instanceof PaprikaReadError)) throw error;
    outcome = 'interrupted';
    message = describeReadFailure(error.failure);
  }

  // Send what is waiting, unless the person cancelled.
  const rest = signal.aborted && outcome === 'done' ? null : batcher.flush();
  if (rest !== null && !(await send(rest))) return finish();
  if (signal.aborted && outcome === 'done') outcome = 'cancelled';
  return finish();

  function finish(): RunResult {
    return { kind: 'finished', outcome, totals, message, asked: [...asked.values()] };
  }
}
