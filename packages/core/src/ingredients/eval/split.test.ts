import { describe, expect, it } from 'vitest';
import { CORRECTIONS_TUNE_SHARE, halfOf, normalizeForSplit, shareOf } from './split';
import { FIXTURE_SETS, loadFixtures } from './fixtures';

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

describe('shareOf', () => {
  // Synthetic lines, written for this test.
  const lines = Array.from({ length: 4000 }, (_, n) => `${n} cups test item ${n % 7}`);

  it('ignores case and white space', () => {
    expect(shareOf('  2 TBSP   oil ', 0.8)).toBe(shareOf('2 tbsp oil', 0.8));
  });

  it.each([0.2, 0.5, 0.8])('puts about %s of lines in the tuning share', (share) => {
    const tune = lines.filter((line) => shareOf(line, share) === 'tune').length;
    expect(Math.abs(tune / lines.length - share)).toBeLessThan(0.03);
  });

  it('moves a line only from blind to tune as the share grows', () => {
    for (const line of lines.slice(0, 500)) {
      if (shareOf(line, 0.5) === 'tune') expect(shareOf(line, 0.8)).toBe('tune');
    }
  });

  it.each([0, 1, -0.1, 1.5, Number.NaN])('rejects a share of %s', (share) => {
    expect(() => shareOf('1 egg', share)).toThrow(RangeError);
  });

  it('leaves the 50/50 rule alone', () => {
    // halfOf reads parity, not the threshold. These are pinned values.
    expect(['1 cup milk', '2 eggs', '3 cups flour'].map((l) => halfOf(l))).toEqual([
      'blind',
      'tune',
      'tune',
    ]);
  });
});

/** The generated sets must follow the 80/20 rule. Failures name ids, never lines. */
describe.each([
  ['corrections-tune', 'tune'],
  ['corrections-blind', 'blind'],
] as const)('%s', (name, share) => {
  it(`holds only lines of the ${share} share`, () => {
    expect(FIXTURE_SETS.some((s) => s.name === name && s.generated)).toBe(true);
    const wrong = loadFixtures(name).filter(
      (f) => shareOf(f.raw, CORRECTIONS_TUNE_SHARE) !== share,
    );
    expect(wrong.map((f) => f.id)).toEqual([]);
  });
});
