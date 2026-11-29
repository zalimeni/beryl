// Keeps the screen awake while cooking (#33), with the Screen Wake Lock API.
// The browser drops the lock when the page is hidden, so it is asked for
// again when the page is visible. Where the API is missing or refuses, the
// status says so and the page carries on.

export type WakeLockStatus = 'idle' | 'held' | 'unsupported' | 'refused';

interface Sentinel {
  release(): Promise<void>;
  addEventListener(type: 'release', listener: () => void): void;
}

interface WakeLockHost {
  wakeLock?: { request(type: 'screen'): Promise<Sentinel> };
}

interface VisibilityHost {
  visibilityState: string;
  addEventListener(type: 'visibilitychange', listener: () => void): void;
  removeEventListener(type: 'visibilitychange', listener: () => void): void;
}

export interface WakeLock {
  start(): void;
  stop(): void;
}

/** `onStatus` hears each change. `host` and `doc` are the browser's, or a mock. */
export function createWakeLock(
  onStatus: (status: WakeLockStatus) => void,
  host: WakeLockHost = navigator as WakeLockHost,
  doc: VisibilityHost = document,
): WakeLock {
  let active = false;
  let sentinel: Sentinel | null = null;
  let requesting = false;

  async function acquire() {
    if (!active || sentinel || requesting) return;
    if (!host.wakeLock) {
      onStatus('unsupported');
      return;
    }
    requesting = true;
    try {
      const lock = await host.wakeLock.request('screen');
      if (!active) {
        // Stopped while the request was out.
        await lock.release().catch(() => undefined);
        return;
      }
      sentinel = lock;
      lock.addEventListener('release', () => {
        if (sentinel === lock) sentinel = null;
      });
      onStatus('held');
    } catch {
      onStatus('refused');
    } finally {
      requesting = false;
    }
  }

  function onVisibility() {
    if (doc.visibilityState === 'visible') void acquire();
  }

  return {
    start() {
      if (active) return;
      active = true;
      doc.addEventListener('visibilitychange', onVisibility);
      void acquire();
    },
    stop() {
      if (!active) return;
      active = false;
      doc.removeEventListener('visibilitychange', onVisibility);
      const lock = sentinel;
      sentinel = null;
      if (lock) void lock.release().catch(() => undefined);
    },
  };
}
