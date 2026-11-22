import { describe, expect, it } from 'vitest';
import { displayUnit, SYMBOL_UNITS } from './units-display';
import { UNIT_TABLE } from './units';

describe('displayUnit', () => {
  it.each([
    ['clove', 1, 'clove'],
    ['clove', 2, 'cloves'],
    ['clove', 0.5, 'clove'],
    ['can', 1, 'tin'],
    ['can', 2, 'tins'],
    ['loaf', 2, 'loaves'],
    ['leaf', 3, 'leaves'],
    ['bunch', 2, 'bunches'],
    ['pinch', 2, 'pinches'],
    ['box', 2, 'boxes'],
    ['dozen', 2, 'dozen'],
    ['cup', 2, 'cups'],
    ['g', 200, 'g'],
    ['kg', 1.5, 'kg'],
    ['ml', 250, 'ml'],
    ['l', 2, 'l'],
    ['tsp', 2, 'tsp'],
    ['fl oz', 2, 'fl oz'],
    ['mystery', 2, 'mystery'],
  ])('%s at %s reads %s', (key, quantity, expected) => {
    expect(displayUnit(key, quantity)).toBe(expected);
  });

  it('never shows the American word for a tin', () => {
    expect(displayUnit('can', 1)).not.toMatch(/can/);
    expect(displayUnit('can', 2)).not.toMatch(/can/);
  });

  it('knows every symbol unit key', () => {
    const keys = new Set(UNIT_TABLE.map((u) => u.key));
    for (const s of SYMBOL_UNITS) expect(keys.has(s)).toBe(true);
  });
});
