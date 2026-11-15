import { describe, expect, it } from 'vitest';
import { failureClasses, renderBlindSummary } from './blind';
import { evaluateFixtures } from './evaluate';
import type { Fixture } from './fixtures';

// Synthetic lines, written for this test. They are not real-world lines.
const fixture = (over: Partial<Fixture> & Pick<Fixture, 'raw'>): Fixture => ({
  id: 't',
  quantity: null,
  unit: null,
  item: 'x',
  note: null,
  shape: 'int',
  ...over,
});

describe('blind summary', () => {
  const lines: Fixture[] = [
    fixture({
      id: 'a',
      raw: '2 cups sugar',
      quantity: 2,
      unit: 'cup',
      item: 'sugar',
      source: 'us-blog',
    }),
    fixture({
      id: 'b',
      raw: '2 cups sugar',
      quantity: 3,
      unit: 'cup',
      item: 'sugar',
      shape: 'wrong-on-purpose',
      source: 'baking',
    }),
    fixture({
      id: 'c',
      raw: '1 onion',
      quantity: 1,
      item: 'onion',
      source: 'baking',
      uncertain: true,
      uncertainReason: 'test',
    }),
  ];

  it('classifies a wrong quantity', () => {
    const [, wrong] = evaluateFixtures(lines);
    expect(failureClasses(wrong!)).toEqual(['quantity: different number']);
  });

  it('prints counts and never a raw line or an id', () => {
    const outcomes = evaluateFixtures(lines);
    const text = renderBlindSummary({
      set: { name: 'demo', blind: true },
      outcomes: outcomes.filter((o) => !o.fixture.uncertain),
      uncertain: outcomes.filter((o) => o.fixture.uncertain),
    });
    expect(text).toContain('quantity: different number');
    expect(text).not.toContain('sugar');
    expect(text).not.toContain('onion');
    expect(text).not.toMatch(/\bb\b.*\bwrong-on-purpose\b.*\b2 cups\b/);
  });
});
