/**
 * Which method steps are ticked on the recipe page. Local to the device: the
 * page keeps this in sessionStorage for a short time. Pure code, no storage.
 */

/** Ticks are dropped this long after the last change. */
export const STEP_STATE_TTL_MS = 3 * 60 * 60 * 1000;

export interface StepState {
  /** Ticked step positions, from 0, sorted. */
  done: number[];
  /** When the state last changed, in ms since the epoch. */
  updatedAt: number;
}

export const emptyStepState: StepState = { done: [], updatedAt: 0 };

/** Tick a step, or untick it. */
export function toggleStep(state: StepState, index: number, now: number): StepState {
  const done = state.done.includes(index)
    ? state.done.filter((n) => n !== index)
    : [...state.done, index].sort((a, b) => a - b);
  return { done, updatedAt: now };
}

export function resetSteps(now: number): StepState {
  return { done: [], updatedAt: now };
}

/** True when the ticks are too old to keep. */
export function isStepStateExpired(state: StepState, now: number): boolean {
  return now - state.updatedAt > STEP_STATE_TTL_MS;
}

export function serializeStepState(state: StepState): string {
  return JSON.stringify(state);
}

/**
 * Read stored text. Anything unreadable, expired, or empty gives the empty
 * state. Positions past `stepCount` are dropped, in case the recipe changed.
 */
export function parseStepState(raw: string | null, now: number, stepCount: number): StepState {
  if (!raw) return emptyStepState;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return emptyStepState;
  }
  if (typeof value !== 'object' || value === null) return emptyStepState;
  const { done, updatedAt } = value as { done?: unknown; updatedAt?: unknown };
  if (!Array.isArray(done) || typeof updatedAt !== 'number' || !Number.isFinite(updatedAt)) {
    return emptyStepState;
  }
  const state: StepState = {
    done: [...new Set(done)]
      .filter((n): n is number => Number.isInteger(n) && n >= 0 && n < stepCount)
      .sort((a, b) => a - b),
    updatedAt,
  };
  return isStepStateExpired(state, now) ? emptyStepState : state;
}
