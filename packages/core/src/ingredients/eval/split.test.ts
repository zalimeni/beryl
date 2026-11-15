import { describe, expect, it } from 'vitest';
import { halfOf, normalizeForSplit } from './split';
import { loadFixtures } from './fixtures';

describe('halfOf', () => {
  it('ignores case and white space', () => {
    expect(halfOf('  1 CUP   milk ')).toBe(halfOf('1 cup milk'));
    expect(normalizeForSplit('  1 CUP   milk ')).toBe('1 cup milk');
  });

  it('gives both halves for different lines', () => {
    const halves = new Set(Array.from({ length: 20 }, (_, n) => halfOf(`${n} cups water`)));
    expect(halves).toEqual(new Set(['tune', 'blind']));
  });
});

/**
 * The files must follow the rule. A failure names fixture ids, never lines,
 * so it cannot show anything from the blind file.
 */
describe.each([
  ['real2-tune', 'tune'],
  ['real2-blind', 'blind'],
] as const)('%s', (name, half) => {
  const fixtures = loadFixtures(name);

  it(`holds only lines of the ${half} half`, () => {
    expect(fixtures.filter((f) => halfOf(f.raw) !== half).map((f) => f.id)).toEqual([]);
  });

  it('has lines from every source category', () => {
    const sources = new Set(fixtures.map((f) => f.source));
    expect([...sources].sort()).toEqual([
      'au-nz',
      'baking',
      'canada',
      'large-us-site',
      'non-english-origin-translated',
      'uk-metric',
      'us-blog',
    ]);
  });
});
