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
    ['1. Chop', ['Chop']],
    ['2) Stir', ['Stir']],
    ['Step 3: Bake', ['Bake']],
    ['STEP3. Bake', ['Bake']],
    ['10 - Rest', ['Rest']],
    ['2 cups water', ['2 cups water']],
    ['2 cups of water go in first', ['2 cups of water go in first']],
    ['350 degrees for 10 minutes', ['350 degrees for 10 minutes']],
    ['1.5 cups stock', ['1.5 cups stock']],
    ['Step 3:', ['Step 3:']],
    ['1.', ['1.']],
    ['350 degrees is the target.', ['350 degrees is the target.']],
  ])('splits %j', (text, expected) => {
    expect(splitSteps(text)).toEqual(expected);
  });
});
