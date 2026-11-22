// Picks the intro line under the cook picture. Pure: the caller supplies the
// random source, so a test can fix it. See docs/voice.md.

import { INTRO_POOLS, type IntroPage } from './phrases';

/** A random source like `Math.random`: a number from 0 up to, but not including, 1. */
export type Random = () => number;

/** One line from the page's pool. Any `random` value, even a bad one, gives a line. */
export function pickIntro(page: IntroPage, random: Random = Math.random): string {
  const pool = INTRO_POOLS[page];
  const value = random();
  const index = Number.isFinite(value) ? Math.floor(value * pool.length) : 0;
  return pool[Math.min(pool.length - 1, Math.max(0, index))] ?? pool[0];
}
