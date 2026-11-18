import { describe, expect, it } from 'vitest';
import { joinSteps, splitSteps } from './steps';

describe('splitSteps', () => {
  it.each([
    ['', []],
    ['  \n\n  ', []],
    ['Chop the onion.', ['Chop the onion.']],
    ['Chop.\nSimmer.', ['Chop.', 'Simmer.']],
    ['Chop.\n\n\nSimmer.\n', ['Chop.', 'Simmer.']],
    ['Chop.\r\nSimmer.\rServe.', ['Chop.', 'Simmer.', 'Serve.']],
    ['  Chop.   \n   Simmer.  ', ['Chop.', 'Simmer.']],
    ['1. Chop.\n2) Simmer.\nStep 3: Serve.', ['Chop.', 'Simmer.', 'Serve.']],
    ['10. Rest.', ['Rest.']],
    ['2 cups of water go in the pot.', ['2 cups of water go in the pot.']],
    ['350 degrees is the target.', ['350 degrees is the target.']],
  ])('splits %j', (text, expected) => {
    expect(splitSteps(text)).toEqual(expected);
  });
});

describe('joinSteps', () => {
  it.each([
    [[], ''],
    [['Chop.'], 'Chop.'],
    [['Chop.', 'Simmer.'], 'Chop.\nSimmer.'],
    [['Chop.\nThen slice.', 'Simmer.'], 'Chop. Then slice.\nSimmer.'],
    [['  ', 'Chop.'], 'Chop.'],
    [['Chop.  \r\n  Then slice.'], 'Chop. Then slice.'],
    [['Chop.\rThen\n\n  slice.'], 'Chop. Then slice.'],
    [['Chop  the   onion.'], 'Chop  the   onion.'],
    [['\n Chop. \n'], 'Chop.'],
  ])('joins %j', (steps, expected) => {
    expect(joinSteps(steps)).toBe(expected);
  });

  it('joins a step of 500,000 white-space characters in under 1000 ms', () => {
    const step = `a${' '.repeat(500_000)}b`;
    const start = performance.now();
    expect(joinSteps([step])).toBe(step);
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it('round-trips through splitSteps', () => {
    const steps = ['Chop the onion.', 'Heat the oil, then add the onion.', 'Serve warm.'];
    expect(splitSteps(joinSteps(steps))).toEqual(steps);
  });
});
