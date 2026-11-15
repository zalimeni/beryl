// Keep the screen awake while an import runs, where the browser allows it.
// It uses the Screen Wake Lock API. The browser drops the lock when the page
// is hidden, so the lock is asked for again when the page is visible again.
// Where the API is missing, or the browser refuses, nothing happens: the
// import runs as it did before.

/** The parts of the wake lock API this file uses. Narrow, so tests can fake them. */
export interface WakeLockSentinelLike {
  readonly released: boolean;
  release(): Promise<void>;
}

export interface WakeLockEnv {
  wakeLock?: { request(type: 'screen'): Promise<WakeLockSentinelLike> };
  document: {
    readonly visibilityState: string;
    addEventListener(type: 'visibilitychange', listener: () => void): void;
    removeEventListener(type: 'visibilitychange', listener: () => void): void;
  };
}

/** The real browser, or null outside one. */
function browserEnv(): WakeLockEnv | null {
  if (typeof navigator === 'undefined' || typeof document === 'undefined') return null;
  return { wakeLock: navigator.wakeLock, document };
}

/**
 * Ask for a screen wake lock. Returns a function that gives it up. Call that
 * function when the import finishes or fails. It is safe to call twice. It
 * never throws, and neither does the request.
 */
export function keepScreenAwake(env: WakeLockEnv | null = browserEnv()): () => void {
  const wakeLock = env?.wakeLock;
  if (!env || !wakeLock) return () => undefined;
  const { document: doc } = env;

  let sentinel: WakeLockSentinelLike | null = null;
  let requesting = false;
  let done = false;

  const acquire = async (): Promise<void> => {
    if (done || requesting || (sentinel !== null && !sentinel.released)) return;
    requesting = true;
    try {
      const lock = await wakeLock.request('screen');
      if (done) await lock.release();
      else sentinel = lock;
    } catch {
      // Unsupported, refused (for example low battery), or the page was hidden. Carry on.
    } finally {
      requesting = false;
    }
  };

  const onVisible = (): void => {
    if (doc.visibilityState === 'visible') void acquire();
  };

  doc.addEventListener('visibilitychange', onVisible);
  void acquire();

  return () => {
    if (done) return;
    done = true;
    doc.removeEventListener('visibilitychange', onVisible);
    const held = sentinel;
    sentinel = null;
    if (held !== null && !held.released) held.release().catch(() => undefined);
  };
}
