import { describe, expect, it } from 'vitest';
import {
  emptyStepState,
  isStepStateExpired,
  parseStepState,
  resetSteps,
  serializeStepState,
  STEP_STATE_TTL_MS,
  toggleStep,
} from './step-state';

const NOW = 1_700_000_000_000;

describe('toggleStep', () => {
  it.each([
    [[], 2, [2]],
    [[2], 0, [0, 2]],
    [[0, 2], 2, [0]],
    [[0], 0, []],
  ])('ticks %j, toggle %i gives %j', (done, index, expected) => {
    const next = toggleStep({ done, updatedAt: 1 }, index, NOW);
    expect(next).toEqual({ done: expected, updatedAt: NOW });
  });
});

describe('resetSteps', () => {
  it('clears every tick', () => {
    expect(resetSteps(NOW)).toEqual({ done: [], updatedAt: NOW });
  });
});

describe('isStepStateExpired', () => {
  it.each([
    [0, false],
    [STEP_STATE_TTL_MS, false],
    [STEP_STATE_TTL_MS + 1, true],
  ])('age %i ms expired: %s', (age, expired) => {
    expect(isStepStateExpired({ done: [0], updatedAt: NOW - age }, NOW)).toBe(expired);
  });
});

describe('parseStepState', () => {
  const fresh = serializeStepState({ done: [2, 0], updatedAt: NOW - 1000 });
  it.each([
    ['null', null, 5, emptyStepState],
    ['empty text', '', 5, emptyStepState],
    ['not JSON', '{oops', 5, emptyStepState],
    ['a number', '7', 5, emptyStepState],
    ['wrong shape', '{"done":"x","updatedAt":1}', 5, emptyStepState],
    ['no time', '{"done":[1]}', 5, emptyStepState],
    [
      'expired',
      serializeStepState({ done: [1], updatedAt: NOW - STEP_STATE_TTL_MS - 1 }),
      5,
      emptyStepState,
    ],
    ['fresh', fresh, 5, { done: [0, 2], updatedAt: NOW - 1000 }],
    ['drops positions past the end', fresh, 2, { done: [0], updatedAt: NOW - 1000 }],
    [
      'drops junk and repeats',
      JSON.stringify({ done: [1, 1, -1, 'a', 1.5], updatedAt: NOW }),
      5,
      { done: [1], updatedAt: NOW },
    ],
  ])('%s', (_name, raw, count, expected) => {
    expect(parseStepState(raw, NOW, count)).toEqual(expected);
  });
});
