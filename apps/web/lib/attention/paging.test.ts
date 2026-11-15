import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RECIPE_LIMIT,
  MAX_RECIPE_LIMIT,
  nextRecipeLimit,
  parseRecipeLimit,
} from './paging';

describe('parseRecipeLimit', () => {
  it.each([
    [undefined, DEFAULT_RECIPE_LIMIT],
    ['', DEFAULT_RECIPE_LIMIT],
    ['abc', DEFAULT_RECIPE_LIMIT],
    ['-5', DEFAULT_RECIPE_LIMIT],
    ['1.5', DEFAULT_RECIPE_LIMIT],
    ['0', DEFAULT_RECIPE_LIMIT],
    ['5', DEFAULT_RECIPE_LIMIT],
    ['10', 10],
    ['30', 30],
    ['100', 100],
    ['101', MAX_RECIPE_LIMIT],
    ['99999', DEFAULT_RECIPE_LIMIT],
    [['40', '50'], 40],
  ])('%j gives %i', (raw, expected) => {
    expect(parseRecipeLimit(raw)).toBe(expected);
  });
});

describe('nextRecipeLimit', () => {
  it.each([
    [10, 20],
    [95, 100],
    [100, 100],
  ])('%i gives %i', (limit, expected) => {
    expect(nextRecipeLimit(limit)).toBe(expected);
  });
});
