/**
 * Cooking timers for the recipe page. A timer stores its end time, not a tick
 * count, so it is right after a tab switch or a sleeping phone. Pure code.
 */

export type TimerStatus = 'running' | 'paused' | 'done';

export interface CookTimer {
  id: string;
  /** What it is for, for example "Step 3: 20 min". */
  label: string;
  status: TimerStatus;
  /** End time in ms since the epoch. Set while running. */
  endsAt: number | null;
  /** Time left in ms. Set while paused. */
  leftMs: number;
}

/** Timers are dropped this long after they finished, or after the last change. */
export const TIMER_TTL_MS = 3 * 60 * 60 * 1000;

export function startTimer(id: string, label: string, seconds: number, now: number): CookTimer {
  const ms = Math.max(1, Math.round(seconds)) * 1000;
  return { id, label, status: 'running', endsAt: now + ms, leftMs: ms };
}

export function remainingMs(timer: CookTimer, now: number): number {
  if (timer.status === 'done') return 0;
  if (timer.status === 'paused' || timer.endsAt === null) return Math.max(0, timer.leftMs);
  return Math.max(0, timer.endsAt - now);
}

export function pauseTimer(timer: CookTimer, now: number): CookTimer {
  if (timer.status !== 'running') return timer;
  return { ...timer, status: 'paused', endsAt: null, leftMs: remainingMs(timer, now) };
}

export function resumeTimer(timer: CookTimer, now: number): CookTimer {
  if (timer.status !== 'paused') return timer;
  return { ...timer, status: 'running', endsAt: now + timer.leftMs };
}

/** Mark running timers whose end has come as done. Returns the ids that just finished. */
export function tickTimers(
  timers: CookTimer[],
  now: number,
): { timers: CookTimer[]; finished: string[] } {
  const finished: string[] = [];
  const next = timers.map((timer) => {
    if (timer.status === 'running' && timer.endsAt !== null && timer.endsAt <= now) {
      finished.push(timer.id);
      return { ...timer, status: 'done' as const, endsAt: timer.endsAt, leftMs: 0 };
    }
    return timer;
  });
  return { timers: finished.length > 0 ? next : timers, finished };
}

/** Add a timer, replacing one with the same id. */
export function upsertTimer(timers: CookTimer[], timer: CookTimer): CookTimer[] {
  return [...timers.filter((t) => t.id !== timer.id), timer];
}

export function removeTimer(timers: CookTimer[], id: string): CookTimer[] {
  return timers.filter((t) => t.id !== id);
}

export function serializeTimers(timers: CookTimer[]): string {
  return JSON.stringify(timers);
}

function isTimer(value: unknown): value is CookTimer {
  if (typeof value !== 'object' || value === null) return false;
  const t = value as Record<string, unknown>;
  return (
    typeof t.id === 'string' &&
    typeof t.label === 'string' &&
    (t.status === 'running' || t.status === 'paused' || t.status === 'done') &&
    (t.endsAt === null || (typeof t.endsAt === 'number' && Number.isFinite(t.endsAt))) &&
    typeof t.leftMs === 'number' &&
    Number.isFinite(t.leftMs)
  );
}

/**
 * Read stored text. Unreadable text gives no timers. A timer that ended more
 * than the time limit ago is dropped. Running timers are not marked done here:
 * call `tickTimers` so the page can alert for them.
 */
export function parseTimers(raw: string | null, now: number): CookTimer[] {
  if (!raw) return [];
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  return value.filter(isTimer).filter((t) => t.endsAt === null || now - t.endsAt <= TIMER_TTL_MS);
}
