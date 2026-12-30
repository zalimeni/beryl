// The parts of the import provider that are not about drawing: the one place
// for a running import, the end of the app, and the watch on another screen's
// run. Pure apart from the timer it is given, so they are tested directly.

import { WATCH_INTERVAL_MS } from './progress';

export interface RunControl {
  /** Take the one place for a running import. False when another has it. */
  claim(): boolean;
  release(): void;
  /** Aborted when the app is left, such as on sign-out. */
  lifetime(): AbortSignal;
  /** Aborted with the app, and by "Cancel import". */
  newCancel(): AbortController;
  /** Call when the provider mounts. The answer is for when it unmounts. */
  mount(): () => void;
}

export function createRunControl(): RunControl {
  let busy = false;
  let life = new AbortController();
  return {
    claim: () => {
      if (busy) return false;
      busy = true;
      return true;
    },
    release: () => {
      busy = false;
    },
    lifetime: () => life.signal,
    newCancel: () => {
      const cancel = new AbortController();
      if (life.signal.aborted) cancel.abort();
      life.signal.addEventListener('abort', () => cancel.abort(), { once: true });
      return cancel;
    },
    mount: () => {
      // React mounts twice in development: a later mount starts a new life.
      if (life.signal.aborted) life = new AbortController();
      return () => life.abort();
    },
  };
}

export interface WatchEnv {
  visible(): boolean;
  every(ms: number, run: () => void): () => void;
}

/**
 * Ask again while another screen is importing, and only while this one is
 * visible. With nothing running there is no timer. The answer stops it.
 */
export function watchRuns(running: boolean, refresh: () => void, env: WatchEnv): () => void {
  if (!running) return () => undefined;
  return env.every(WATCH_INTERVAL_MS, () => {
    if (env.visible()) refresh();
  });
}
