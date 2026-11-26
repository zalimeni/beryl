import { describe, expect, it } from 'vitest';
import { findDurations, formatCountdown, formatDurationLabel } from './durations';

describe('findDurations', () => {
  it.each([
    ['Simmer for 20 minutes.', 1200, '20 minutes'],
    ['Simmer for 1 minute', 60, '1 minute'],
    ['Stir for 30 seconds', 30, '30 seconds'],
    ['Cook 90 secs', 90, '90 secs'],
    ['Rest 2 hours', 7200, '2 hours'],
    ['Rest 1 hr', 3600, '1 hr'],
    ['Rest 3 hrs', 10800, '3 hrs'],
    ['Bake 25 mins', 1500, '25 mins'],
    ['Bake 25 min.', 1500, '25 min'],
    ['Fry 30s', 30, '30s'],
    ['Fry 15m', 900, '15m'],
    ['Chill 2h', 7200, '2h'],
    ['Bake 25-30 mins', 1500, '25-30 mins'],
    ['Bake 25 - 30 mins', 1500, '25 - 30 mins'],
    ['Bake 25–30 minutes', 1500, '25–30 minutes'],
    ['Bake 25 to 30 minutes', 1500, '25 to 30 minutes'],
    ['Chill 2-3 hours', 7200, '2-3 hours'],
    ['Bake 10 minutes to 15 minutes', 600, '10 minutes to 15 minutes'],
    ['Roast 1 hour to 1 hour 30 minutes', 3600, '1 hour to 1 hour 30 minutes'],
    ['Roast for 1 hour 15 minutes', 4500, '1 hour 15 minutes'],
    ['Roast for 1 hour and 15 minutes', 4500, '1 hour and 15 minutes'],
    ['Roast for 1 hr, 30 mins', 5400, '1 hr, 30 mins'],
    ['Roast 1h30m', 5400, '1h30m'],
    ['Simmer 1½ hours', 5400, '1½ hours'],
    ['Simmer 1 1/2 hours', 5400, '1 1/2 hours'],
    ['Simmer 1.5 hours', 5400, '1.5 hours'],
    ['Simmer ½ hour', 1800, '½ hour'],
    ['Simmer half an hour', 1800, 'half an hour'],
    ['Simmer for an hour', 3600, 'an hour'],
    ['Stir for a minute', 60, 'a minute'],
    ['A 20-minute simmer', 1200, '20-minute'],
    ['SIMMER 20 MINUTES', 1200, '20 MINUTES'],
  ])('%s', (step, seconds, text) => {
    const found = findDurations(step);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ seconds, text });
    expect(step.slice(found[0]!.start, found[0]!.end)).toBe(text);
  });

  it.each([
    'Add 200 g flour',
    'Heat the oven to 180C',
    'Use a 5 cm tin',
    'Cut into 2 mm slices',
    'Add 5 m',
    'Mince the garlic',
    'Serves 4',
    'Make 3 sheets',
    'Marinate for 48 hours',
    'Wait 0 minutes',
    'Stir the mixture',
  ])('finds nothing in %s', (step) => {
    expect(findDurations(step)).toEqual([]);
  });

  it('finds several times in one step, left to right', () => {
    const found = findDurations('Sear 2 minutes a side, then rest 5 minutes and bake 20-25 mins.');
    expect(found.map((d) => d.seconds)).toEqual([120, 300, 1200]);
  });
});

describe('formatDurationLabel', () => {
  it.each([
    [1200, '20 min'],
    [4500, '1 h 15 min'],
    [30, '30 sec'],
    [3600, '1 h'],
    [90, '1 min 30 sec'],
    [0, '0 sec'],
  ])('%i seconds is %s', (seconds, label) => {
    expect(formatDurationLabel(seconds)).toBe(label);
  });
});

describe('formatCountdown', () => {
  it.each([
    [1_200_000, '20:00'],
    [59_001, '1:00'],
    [5_000, '0:05'],
    [3_600_000, '1:00:00'],
    [4_500_000, '1:15:00'],
    [0, '0:00'],
    [-5, '0:00'],
  ])('%i ms is %s', (ms, clock) => {
    expect(formatCountdown(ms)).toBe(clock);
  });
});
