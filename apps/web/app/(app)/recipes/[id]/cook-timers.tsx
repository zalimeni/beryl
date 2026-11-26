'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  formatCountdown,
  parseTimers,
  pauseTimer,
  remainingMs,
  removeTimer,
  resumeTimer,
  serializeTimers,
  startTimer,
  tickTimers,
  upsertTimer,
  type CookTimer,
} from '@beryl/core';
import { readSession, removeSession, timersKey, writeSession } from './session';
import './cook-steps.css';

/*
 * The timers of the recipe on screen. They live in a small store so the step
 * buttons far down the page and the bar at the top share them without one
 * wrapper around the whole page. A timer keeps its end time, and the store is
 * copied to sessionStorage on every change, so a visit to Plan and back keeps
 * them. There is no server state.
 */

const NONE: CookTimer[] = [];
let activeRecipe: string | null = null;
let timers: CookTimer[] = NONE;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function save() {
  if (!activeRecipe) return;
  if (timers.length === 0) removeSession(timersKey(activeRecipe));
  else writeSession(timersKey(activeRecipe), serializeTimers(timers));
}

function set(next: CookTimer[]) {
  timers = next.length === 0 ? NONE : next;
  save();
  emit();
}

let audio: AudioContext | null = null;

/** Made on a tap, because browsers only allow sound after one. */
function unlockAudio() {
  try {
    audio ??= new window.AudioContext();
    if (audio.state === 'suspended') void audio.resume();
  } catch {
    audio = null;
  }
}

function beep() {
  try {
    if (!audio) return;
    for (let i = 0; i < 3; i += 1) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      const at = audio.currentTime + i * 0.35;
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.2, at);
      gain.gain.setValueAtTime(0, at + 0.2);
      osc.connect(gain).connect(audio.destination);
      osc.start(at);
      osc.stop(at + 0.25);
    }
  } catch {
    // No sound. The alert in the page and the vibration still show.
  }
}

function announce(label: string) {
  beep();
  try {
    navigator.vibrate?.([300, 150, 300, 150, 300]);
  } catch {
    // Not supported here.
  }
  try {
    // Only if the person has already allowed it. Never asked for here.
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      new Notification('Timer done', { body: label });
    }
  } catch {
    // Some phones throw when a page makes a Notification. The page alert shows.
  }
}

export function startCookTimer(id: string, label: string, seconds: number) {
  unlockAudio();
  set(upsertTimer(timers, startTimer(id, label, seconds, Date.now())));
}

function changeTimer(id: string, change: (timer: CookTimer) => CookTimer) {
  set(timers.map((timer) => (timer.id === id ? change(timer) : timer)));
}

function useTimers(): CookTimer[] {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => timers,
    () => NONE,
  );
}

/** Finish any timer that ended while the page was away, and alert for it. */
function settle(now: number) {
  const result = tickTimers(timers, now);
  if (result.finished.length === 0) return;
  set(result.timers);
  for (const id of result.finished) {
    const timer = result.timers.find((t) => t.id === id);
    if (timer) announce(timer.label);
  }
}

/**
 * The bar of running timers. Put it near the top of the page: it sticks under
 * the app bar while the recipe scrolls. It draws nothing with no timers.
 */
export function TimerBar({ recipeId }: { recipeId: string }) {
  const list = useTimers();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    activeRecipe = recipeId;
    timers = NONE;
    const stamp = Date.now();
    const stored = parseTimers(readSession(timersKey(recipeId)), stamp);
    timers = stored.length === 0 ? NONE : stored;
    emit();
    settle(stamp);
    return () => {
      activeRecipe = null;
      timers = NONE;
      emit();
    };
  }, [recipeId]);

  const running = list.some((t) => t.status === 'running');
  useEffect(() => {
    if (!running) return;
    const tick = () => {
      const stamp = Date.now();
      setNow(stamp);
      settle(stamp);
    };
    tick();
    const interval = window.setInterval(tick, 1000);
    // A phone may freeze the page in the background. Catch up when it is shown.
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [running]);

  if (list.length === 0) return null;
  const stamp = now;
  return (
    <aside className="timer-bar" aria-label="Timers">
      <ul role="list">
        {list.map((timer) =>
          timer.status === 'done' ? (
            <li key={timer.id} className="timer-done" role="alert">
              <span className="timer-label">Timer done: {timer.label}</span>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => set(removeTimer(timers, timer.id))}
              >
                Dismiss
              </button>
            </li>
          ) : (
            <li key={timer.id}>
              <span className="timer-label">{timer.label}</span>
              <span className="timer-clock">{formatCountdown(remainingMs(timer, stamp))}</span>
              <button
                type="button"
                className="btn btn-secondary"
                aria-label={`${timer.status === 'running' ? 'Pause' : 'Resume'} timer, ${timer.label}`}
                onClick={() =>
                  changeTimer(timer.id, (t) =>
                    t.status === 'running' ? pauseTimer(t, Date.now()) : resumeTimer(t, Date.now()),
                  )
                }
              >
                {timer.status === 'running' ? 'Pause' : 'Resume'}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                aria-label={`Cancel timer, ${timer.label}`}
                onClick={() => set(removeTimer(timers, timer.id))}
              >
                Cancel
              </button>
            </li>
          ),
        )}
      </ul>
    </aside>
  );
}
