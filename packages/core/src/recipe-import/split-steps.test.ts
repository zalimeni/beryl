import { describe, expect, it } from 'vitest';
import { splitSteps } from './split-steps';

describe('splitSteps', () => {
  it.each([
    ['', []],
    ['  \n\n  ', []],
    ['Chop the onion.', ['Chop the onion.']],
    ['Chop.\nSimmer.', ['Chop.', 'Simmer.']],
    ['Chop.\r\nSimmer.\rServe.', ['Chop.', 'Simmer.', 'Serve.']],
    ['1. Chop.\n2) Simmer.\nStep 3: Serve.', ['Chop.', 'Simmer.', 'Serve.']],
    ['350 degrees is the target.', ['350 degrees is the target.']],
  ])('splits %j', (text, expected) => {
    expect(splitSteps(text)).toEqual(expected);
  });
});
