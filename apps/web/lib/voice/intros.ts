// Picks the intro line under the cook picture. Pure: the caller supplies the
// random source, so a test can fix it. See docs/voice.md.

import { INTRO_POOLS, type IntroPage } from './phrases';

/** A random source like `Math.random`: a number from 0 up to, but not including, 1. */
export type Random = () => number;

/** How long one line stays on a page. */
export const INTRO_WINDOW_MS = 60 * 60 * 1000;

/**
 * The default source: the same number all through one hour. A page is read
 * again in the background (after a change, or on return to the app), and the
 * line must not change under the reader when it is (#533). The golden ratio
 * spreads one hour from the next.
 */
export function steadyRandom(page: IntroPage, now: number = Date.now()): number {
  const window = Math.floor(now / INTRO_WINDOW_MS);
  const offset = Object.keys(INTRO_POOLS).indexOf(page);
  return ((window + offset) * 0.618033988749895) % 1;
}

/** One line from the page's pool. Any `random` value, even a bad one, gives a line. */
export function pickIntro(page: IntroPage, random: Random = () => steadyRandom(page)): string {
  const pool = INTRO_POOLS[page];
  const value = random();
  const index = Number.isFinite(value) ? Math.floor(value * pool.length) : 0;
  return pool[Math.min(pool.length - 1, Math.max(0, index))] ?? pool[0];
}
