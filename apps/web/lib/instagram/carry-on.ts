// Whether a stopped Instagram run can be carried on from its stored links, and
// what the summary becomes when it cannot. Pure apart from the two requests.

import type { RunReport } from './run';

export const LOST_MESSAGE =
  'We cannot carry that import on. Choose the file again and set Start from post to where it stopped.';

export interface CarryOnDeps {
  /** The stored post links, or null when there are none. Throws on a network failure. */
  links(): Promise<string[] | null>;
  /** Start the run again. `gone` when there is no such run to carry on. */
  start(total: number, done: number): Promise<{ ok: boolean; gone?: true }>;
}

export type CarryOn =
  | { kind: 'go'; links: string[]; first: number }
  /** `lost`: asking again cannot help. Otherwise it may work next time. */
  | { kind: 'failed'; lost: boolean };

/** `reached` is as far as this screen knows the run got. */
export async function planCarryOn(deps: CarryOnDeps, reached: number): Promise<CarryOn> {
  const links = await deps.links();
  if (links === null || reached >= links.length) return { kind: 'failed', lost: true };
  const { ok, gone } = await deps.start(links.length, reached);
  if (!ok) return { kind: 'failed', lost: gone === true };
  return { kind: 'go', links, first: reached };
}

/** The summary of a run that cannot be carried on: it no longer offers to. */
export function withoutCarryOn<V extends { report: RunReport; runId: string | null }>(view: V): V {
  return { ...view, runId: null, report: { ...view.report, nextStart: null } };
}
