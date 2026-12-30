import { describe, expect, it } from 'vitest';
import { INTRO_WINDOW_MS, pickIntro, steadyRandom } from './intros';
import { INTRO_POOLS, SHARE_LINES, type IntroPage } from './phrases';
import { introProblems } from './rules';

const pages = Object.keys(INTRO_POOLS) as IntroPage[];

describe('the intro pools', () => {
  it.each(pages)('%s has four lines or more, with no repeat', (page) => {
    const pool: readonly string[] = INTRO_POOLS[page];
    expect(pool.length).toBeGreaterThanOrEqual(4);
    expect(new Set(pool).size).toBe(pool.length);
  });

  it.each(pages.flatMap((page) => INTRO_POOLS[page].map((line) => [page, line] as const)))(
    '%s line %j keeps to the voice limits',
    (_page, line) => {
      expect(introProblems(line)).toEqual([]);
      expect(line.length).toBeLessThanOrEqual(60);
    },
  );

  it('has no line in two pools', () => {
    const all = pages.flatMap((page) => [...INTRO_POOLS[page]]);
    expect(new Set(all).size).toBe(all.length);
  });

  it('allows at most one exclamation mark a line', () => {
    for (const line of [...pages.flatMap((page) => INTRO_POOLS[page]), ...SHARE_LINES]) {
      expect(line.split('!').length - 1).toBeLessThanOrEqual(1);
    }
  });
});

describe('pickIntro', () => {
  it.each(pages)('%s returns every line for suitable random values', (page) => {
    const pool = INTRO_POOLS[page];
    const picked = pool.map((_line, i) => pickIntro(page, () => (i + 0.5) / pool.length));
    expect(picked).toEqual([...pool]);
  });

  it.each([
    ['zero', 0],
    ['just under one', 0.9999999999],
    ['one', 1],
    ['negative', -0.5],
    ['not a number', Number.NaN],
    ['infinite', Number.POSITIVE_INFINITY],
  ])('stays in the pool when the random value is %s', (_name, value) => {
    for (const page of pages) {
      expect(INTRO_POOLS[page]).toContain(pickIntro(page, () => value));
    }
  });

  it('uses the steady source when none is given', () => {
    expect(INTRO_POOLS.plan).toContain(pickIntro('plan'));
  });
});

describe('steadyRandom', () => {
  const start = 500_000 * INTRO_WINDOW_MS;

  it.each(pages)('%s holds one value for an hour, then moves', (page) => {
    const first = steadyRandom(page, start);
    expect(steadyRandom(page, start + INTRO_WINDOW_MS - 1)).toBe(first);
    expect(steadyRandom(page, start + INTRO_WINDOW_MS)).not.toBe(first);
  });

  it.each(pages)('%s reaches every line in a few days', (page) => {
    const pool = INTRO_POOLS[page];
    const seen = new Set(
      Array.from({ length: 72 }, (_, hour) =>
        pickIntro(page, () => steadyRandom(page, start + hour * INTRO_WINDOW_MS)),
      ),
    );
    expect(seen.size).toBe(pool.length);
  });
});
