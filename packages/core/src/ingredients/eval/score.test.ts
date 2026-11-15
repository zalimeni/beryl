import { describe, expect, it } from 'vitest';
import { parseIngredientLine } from '../parse';
import { accuracy, evaluateFixtures } from './evaluate';
import type { Fixture } from './fixtures';
import { score } from './score';

// Synthetic lines, written for this test.
const base: Fixture = {
  id: 't',
  raw: '2 cups sugar, sifted',
  quantity: 2,
  unit: 'cup',
  item: 'sugar',
  note: 'sifted',
  shape: 'int',
};

describe('score with assert', () => {
  it.each([
    ['no list: every field counts', {}, { line: true, item: true }],
    ['a wrong item that is asserted', { item: 'salt' }, { line: false, item: false }],
    [
      'a wrong item that is not asserted',
      { item: 'salt', assert: ['quantity', 'unit', 'note'] as Fixture['assert'] },
      { line: true, item: true },
    ],
    [
      'a wrong quantity that is asserted, item not asserted',
      { quantity: 3, item: null, assert: ['quantity', 'unit'] as Fixture['assert'] },
      { line: false, quantity: false },
    ],
  ])('%s', (_name, over, want) => {
    const fixture = { ...base, ...over };
    expect(score(fixture, parseIngredientLine(fixture.raw))).toMatchObject(want);
  });

  it('counts only asserted fields in the accuracy columns', () => {
    const outcomes = evaluateFixtures([
      base,
      {
        ...base,
        id: 'u',
        raw: '1 tbsp oil',
        quantity: 1,
        unit: 'tbsp',
        item: null,
        note: null,
        assert: ['quantity', 'unit'],
      },
    ]);
    const a = accuracy(outcomes);
    expect(a.total).toBe(2);
    expect(a.totals).toEqual({ quantity: 2, unit: 2, item: 1, packageSize: 1, note: 1 });
    expect([a.item, a.line]).toEqual([1, 2]);
  });
});
