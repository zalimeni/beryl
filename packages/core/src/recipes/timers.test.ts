import { describe, expect, it } from 'vitest';
import {
  parseTimers,
  pauseTimer,
  remainingMs,
  removeTimer,
  resumeTimer,
  serializeTimers,
  startTimer,
  tickTimers,
  TIMER_TTL_MS,
  upsertTimer,
} from './timers';

const NOW = 1_700_000_000_000;

describe('startTimer and remainingMs', () => {
  it.each([
    [0, 1200_000],
    [60_000, 1140_000],
    [1200_000, 0],
    [9999_000, 0],
  ])('after %i ms there are %i ms left', (elapsed, left) => {
    const timer = startTimer('a', 'Step 1: 20 min', 1200, NOW);
    expect(remainingMs(timer, NOW + elapsed)).toBe(left);
  });
});

describe('pause and resume', () => {
  it('keeps the time left while paused and counts on after resume', () => {
    const timer = startTimer('a', 'x', 600, NOW);
    const paused = pauseTimer(timer, NOW + 100_000);
    expect(paused.status).toBe('paused');
    expect(remainingMs(paused, NOW + 900_000)).toBe(500_000);
    const resumed = resumeTimer(paused, NOW + 1_000_000);
    expect(remainingMs(resumed, NOW + 1_200_000)).toBe(300_000);
  });

  it.each(['pause', 'resume'] as const)('%s on the wrong status changes nothing', (what) => {
    const timer = startTimer('a', 'x', 60, NOW);
    const done = { ...timer, status: 'done' as const };
    expect((what === 'pause' ? pauseTimer : resumeTimer)(done, NOW)).toBe(done);
  });
});

describe('tickTimers', () => {
  it.each([
    [1000, [], 'running'],
    [60_000, ['a'], 'done'],
    [120_000, ['a'], 'done'],
  ])('at %i ms, finished %j', (elapsed, finished, status) => {
    const result = tickTimers([startTimer('a', 'x', 60, NOW)], NOW + elapsed);
    expect(result.finished).toEqual(finished);
    expect(result.timers[0]!.status).toBe(status);
  });

  it('does not finish a paused timer, or one already done twice', () => {
    const paused = pauseTimer(startTimer('p', 'x', 60, NOW), NOW + 1000);
    const first = tickTimers([paused, startTimer('d', 'x', 1, NOW)], NOW + 5_000_000);
    expect(first.finished).toEqual(['d']);
    expect(tickTimers(first.timers, NOW + 6_000_000).finished).toEqual([]);
  });
});

describe('upsertTimer and removeTimer', () => {
  it('replaces a timer with the same id, and removes by id', () => {
    const a = startTimer('a', 'one', 60, NOW);
    const b = startTimer('b', 'two', 60, NOW);
    const again = startTimer('a', 'three', 120, NOW);
    expect(upsertTimer([a, b], again).map((t) => t.label)).toEqual(['two', 'three']);
    expect(removeTimer([a, b], 'a')).toEqual([b]);
  });
});

describe('parseTimers', () => {
  const good = startTimer('a', 'x', 60, NOW);
  it.each([
    ['null', null, 0],
    ['not JSON', '[oops', 0],
    ['not a list', '{"a":1}', 0],
    ['junk entries', '[1,"a",{"id":1}]', 0],
    ['a good timer', serializeTimers([good]), 1],
    [
      'a timer that ended long ago',
      serializeTimers([{ ...good, status: 'done', endsAt: NOW - TIMER_TTL_MS - 1 }]),
      0,
    ],
  ])('%s', (_name, raw, count) => {
    expect(parseTimers(raw, NOW + 1000)).toHaveLength(count);
  });
});
