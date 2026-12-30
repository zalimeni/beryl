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
