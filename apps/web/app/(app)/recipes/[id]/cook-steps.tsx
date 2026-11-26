'use client';

import { useEffect, useSyncExternalStore } from 'react';
import {
  emptyStepState,
  findDurations,
  formatDurationLabel,
  parseStepState,
  resetSteps,
  serializeStepState,
  toggleStep,
  type StepState,
} from '@beryl/core';
import { startCookTimer } from './cook-timers';
import { readSession, removeSession, stepsKey, writeSession } from './session';
import './cook-steps.css';

interface StepListProps {
  steps: string[];
  /** Positions of the ticked steps. */
  done: number[];
  onToggle: (index: number) => void;
  onTimer: (index: number, offset: number, seconds: number) => void;
}

/** The numbered steps. Each number is a tick box. Plain markup, so it can be tested. */
export function StepList({ steps, done, onToggle, onTimer }: StepListProps) {
  return (
    // role="list" keeps the list semantics that some screen readers drop
    // when the list style is removed.
    <ol className="steps" role="list">
      {steps.map((step, index) => {
        const ticked = done.includes(index);
        const times = findDurations(step);
        return (
          <li key={index} className={ticked ? 'step-done' : undefined}>
            <button
              type="button"
              className="step-toggle"
              aria-pressed={ticked}
              aria-label={`Step ${index + 1} done`}
              onClick={() => onToggle(index)}
            >
              <span className="step-mark" aria-hidden="true">
                {ticked ? (
                  <svg viewBox="0 0 16 16" width="16" height="16" focusable="false">
                    <path
                      d="M3 8.5l3.2 3L13 4.5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                ) : (
                  index + 1
                )}
              </span>
            </button>
            <div className="step-body">
              <span className="step-text">{step}</span>
              {times.length > 0 ? (
                <div className="step-timers">
                  {times.map((time) => (
                    <button
                      key={time.start}
                      type="button"
                      className="btn btn-secondary timer-chip"
                      aria-label={`Start ${formatDurationLabel(time.seconds)} timer for step ${index + 1}`}
                      onClick={() => onTimer(index, time.start, time.seconds)}
                    >
                      {`Timer ${formatDurationLabel(time.seconds)}`}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * The method with tick boxes and timer buttons. Ticks are kept in
 * sessionStorage for a few hours, so a quick trip to another tab does not lose
 * them. Nothing goes to the server.
 */
const NO_TICKS: StepState = emptyStepState;
let ticks: StepState = NO_TICKS;
let ticksRecipe: string | null = null;
const tickListeners = new Set<() => void>();

function setTicks(next: StepState) {
  ticks = next;
  for (const listener of tickListeners) listener();
}

function useTicks(): StepState {
  return useSyncExternalStore(
    (listener) => {
      tickListeners.add(listener);
      return () => tickListeners.delete(listener);
    },
    () => ticks,
    () => NO_TICKS,
  );
}

export function CookSteps({ recipeId, steps }: { recipeId: string; steps: string[] }) {
  const state = useTicks();
  const count = steps.length;

  useEffect(() => {
    ticksRecipe = recipeId;
    const loaded = parseStepState(readSession(stepsKey(recipeId)), Date.now(), count);
    // An empty or expired result also clears what is stored.
    if (loaded.done.length === 0) removeSession(stepsKey(recipeId));
    setTicks(loaded);
    return () => {
      ticksRecipe = null;
      setTicks(NO_TICKS);
    };
  }, [recipeId, count]);

  function update(next: StepState) {
    setTicks(next);
    if (ticksRecipe !== recipeId) return;
    if (next.done.length === 0) removeSession(stepsKey(recipeId));
    else writeSession(stepsKey(recipeId), serializeStepState(next));
  }

  return (
    <>
      {state.done.length > 0 ? (
        <p>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => update(resetSteps(Date.now()))}
          >
            Reset steps
          </button>
        </p>
      ) : null}
      <StepList
        steps={steps}
        done={state.done}
        onToggle={(index) => update(toggleStep(state, index, Date.now()))}
        onTimer={(index, offset, seconds) =>
          startCookTimer(
            `${index}:${offset}`,
            `Step ${index + 1}, ${formatDurationLabel(seconds)}`,
            seconds,
          )
        }
      />
    </>
  );
}
