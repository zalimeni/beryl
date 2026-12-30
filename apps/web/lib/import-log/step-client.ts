// One step of an import, sent from the browser. It is a plain request and not
// a server action: Next runs server actions one at a time and drops the answer
// of one the person navigates away from, so a long import could not use them.

import type { StartRun } from './progress-db';

export const STEP_PATH = '/import/step';

export type Step =
  | ({ op: 'start' } & StartRun)
  | { op: 'stop'; runId: string }
  | { op: 'links'; runId: string }
  | { op: 'instagram'; input: unknown }
  | { op: 'paprika'; input: unknown }
  | { op: 'link'; url: string; attempt: number };

/** The answer of a step whose run another step still holds. */
export const STEP_BUSY = {
  ok: false,
  busy: true,
  message: 'An earlier import step is still finishing.',
} as const;

/** The answer of a step on a run that is another member's. */
export const STEP_REFUSED = {
  ok: false,
  message: 'That import was started by someone else, so it cannot be carried on here.',
} as const;

/** How long to wait before asking again, and how often: past the 70 seconds a claim lasts. */
export const BUSY_WAIT_MS = 5000;
export const BUSY_TRIES = 18;

/**
 * Send a step, and while the server says the run is busy, wait and send it
 * again. `onWait` is told, so the page can say so.
 */
export async function sendWhenFree<T extends object>(options: {
  send: () => Promise<T>;
  wait: (ms: number) => Promise<void>;
  onWait?: () => void;
  signal?: AbortSignal;
}): Promise<T> {
  let answer = await options.send();
  for (let tries = 0; tries < BUSY_TRIES && 'busy' in answer; tries += 1) {
    if (options.signal?.aborted) break;
    options.onWait?.();
    await options.wait(BUSY_WAIT_MS);
    if (options.signal?.aborted) break;
    answer = await options.send();
  }
  return answer;
}

/** Send one step and give back its JSON. Throws when there is no usable answer. */
export async function postStep<T>(step: Step | FormData): Promise<T> {
  const form = step instanceof FormData;
  const response = await fetch(STEP_PATH, {
    method: 'POST',
    headers: form ? undefined : { 'Content-Type': 'application/json' },
    body: form ? step : JSON.stringify(step),
  });
  // A signed-out request is redirected to the sign-in page, which is not JSON.
  if (!response.ok || response.redirected) throw new Error('import step failed');
  return (await response.json()) as T;
}
