// The browser's loop over the server's short runs (#512). Pure apart from the
// injected `call` and `wait`, so it is tested without a server.
//
// One server call reads a few dozen posts and says where to carry on
// (`nextStart`). The loop calls again from there, with the same run id, until
// every post is reached, and merges the reports. A call that fails is tried
// once more after a short wait. If it fails again the loop stops and gives
// back what it has, with the post to start from.

import { sendWhenFree } from '../import-log/step-client';
import type { RunReport } from './run';

export type CallResponse =
  | { ok: true; report: RunReport }
  /** `busy`: an earlier call of this run is still going on the server. */
  | { ok: false; message: string; busy?: true };

export interface LoopInput {
  /** Index of the first post to read. */
  first: number;
  /** Total posts in the collection, for progress. */
  total: number;
  /** Make one server call from `start`. May throw. */
  call(start: number): Promise<CallResponse>;
  wait(ms: number): Promise<void>;
  /** Called after each call that worked, with the posts reached so far. */
  onProgress?(reached: number, total: number): void;
  retryWaitMs?: number;
  /** Called while waiting for an earlier call to end. */
  onWait?(): void;
  /** Aborted when the app is left: no further call is made. */
  signal?: AbortSignal;
}

export interface LoopResult {
  /** Everything merged so far, or null when no call worked. */
  report: RunReport | null;
  /** Where to start next (zero-based), or null when every post was reached. */
  stoppedAt: number | null;
  /** The server's message for the call that failed last, when it gave one. */
  message: string | null;
}

/** Add the report of a later call to the merged report. */
export function mergeRuns(merged: RunReport, next: RunReport): RunReport {
  return {
    imported: [...merged.imported, ...next.imported],
    noRecipe: [...merged.noRecipe, ...next.noRecipe],
    noRecipeByMessage: [...merged.noRecipeByMessage, ...next.noRecipeByMessage],
    failed: [...merged.failed, ...next.failed],
    replaced: merged.replaced + next.replaced,
    unchanged: merged.unchanged + next.unchanged,
    kept: merged.kept + next.kept,
    asked: [...merged.asked, ...next.asked],
    unread: [...merged.unread, ...next.unread],
    skipped: merged.skipped + next.skipped,
    needCheck: merged.needCheck + next.needCheck,
    nextStart: next.nextStart,
    total: merged.total,
  };
}

/** One call, waiting for as long as the server is still on an earlier one. */
async function attempt(input: LoopInput, start: number): Promise<CallResponse> {
  try {
    return await sendWhenFree({
      send: () => input.call(start),
      wait: (ms) => input.wait(ms),
      onWait: () => input.onWait?.(),
      signal: input.signal,
    });
  } catch {
    return { ok: false, message: '' };
  }
}

/** Read every post from `first`, one short call at a time. */
export async function runCollection(input: LoopInput): Promise<LoopResult> {
  let merged: RunReport | null = null;
  let start = input.first;
  for (;;) {
    if (input.signal?.aborted) return { report: merged, stoppedAt: start, message: null };
    let response = await attempt(input, start);
    if (!response.ok) {
      await input.wait(input.retryWaitMs ?? 2000);
      if (input.signal?.aborted) return { report: merged, stoppedAt: start, message: null };
      response = await attempt(input, start);
    }
    if (!response.ok) {
      return { report: merged, stoppedAt: start, message: response.message || null };
    }
    merged = merged === null ? response.report : mergeRuns(merged, response.report);
    const next = response.report.nextStart;
    if (next === null) return { report: merged, stoppedAt: null, message: null };
    input.onProgress?.(next, input.total);
    // A call that reached nothing new would repeat for ever: stop here.
    if (next <= start) return { report: merged, stoppedAt: next, message: null };
    start = next;
  }
}
