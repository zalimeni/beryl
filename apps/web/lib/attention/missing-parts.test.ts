import { describe, expect, it } from 'vitest';
import { missingPartsLabel, missingPartsOf } from './missing-parts';

describe('missingPartsLabel', () => {
  it.each([
    [false, false, null],
    [true, false, 'No ingredients yet'],
    [false, true, 'No method yet'],
    [true, true, 'No ingredients or method yet'],
  ])('ingredients %s, steps %s gives %s', (missingIngredients, missingSteps, expected) => {
    expect(missingPartsLabel({ missingIngredients, missingSteps })).toBe(expected);
  });
});

describe('missingPartsOf', () => {
  it.each([
    [['1 egg'], ['Beat.'], false, false],
    [[], ['Beat.'], true, false],
    [['  '], ['Beat.'], true, false],
    [['1 egg'], [], false, true],
    [['1 egg'], ['', '  '], false, true],
    [[], [], true, true],
  ])('%j and %j', (lines, steps, missingIngredients, missingSteps) => {
    expect(missingPartsOf(lines, steps)).toEqual({ missingIngredients, missingSteps });
  });
});
