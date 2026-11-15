// The browser side of a Paprika import: read the file, build batches, send
// them one at a time, and keep the totals. Everything it needs from outside
// is passed in, so it is tested with a fake server.

import { PaprikaReadError } from './bounded';
import { Batcher, type BatchItem } from './batch';
import { PAPRIKA_FILE_LIMITS, type PaprikaFileLimits } from './limits';
import { describeReadFailure } from './messages';
import { openPaprikaFile } from './read-file';
import {
  addBatchResult,
  emptyTotals,
  type BatchResult,
  type Outcome,
  type Totals,
} from './summary';

export interface BatchRequest {
  status: 'keep' | 'to_try';
  excludeFromFixtures: boolean;
  items: BatchItem[];
}

export type BatchResponse = { ok: true; result: BatchResult } | { ok: false; message: string };

export type Progress = { phase: 'reading' } | { phase: 'importing'; done: number; total: number };

export interface RunInput {
  file: Blob;
  status: 'keep' | 'to_try';
  excludeFromFixtures: boolean;
  sendBatch: (request: BatchRequest) => Promise<BatchResponse>;
  signal: AbortSignal;
  onProgress: (progress: Progress) => void;
  limits?: PaprikaFileLimits;
}

export type RunResult =
  | { kind: 'refused'; message: string }
  | { kind: 'finished'; outcome: Outcome; totals: Totals; message: string | null };

/**
 * Run an import. Cancelling stops further batches. A batch already sent
 * still finishes on the server, and its counts are kept. A batch that fails,
 * or a file problem part way through, ends the run as "interrupted". Running
 * the same file again skips what was saved.
 */
export async function runPaprikaImport(input: RunInput): Promise<RunResult> {
  const { file, status, excludeFromFixtures, sendBatch, signal, onProgress } = input;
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

  let totals = emptyTotals(source.total);
  let outcome: Outcome = 'done';
  let message: string | null = null;
  onProgress({ phase: 'importing', done: 0, total: totals.total });

  const send = async (items: BatchItem[]): Promise<boolean> => {
    let response: BatchResponse;
    try {
      response = await sendBatch({ status, excludeFromFixtures, items });
    } catch {
      response = { ok: false, message: 'The connection stopped.' };
    }
    if (!response.ok) {
      outcome = 'interrupted';
      message = response.message;
      return false;
    }
    totals = addBatchResult(totals, response.result, items.length);
    onProgress({ phase: 'importing', done: totals.processed, total: totals.total });
    return true;
  };

  const batcher = new Batcher();
  try {
    for await (const entry of source.entries()) {
      if (signal.aborted) break;
      const item: BatchItem = entry.ok
        ? { position: entry.position, fields: entry.fields }
        : { position: entry.position, readError: entry.failure };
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
    return { kind: 'finished', outcome, totals, message };
  }
}
