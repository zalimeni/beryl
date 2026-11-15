import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FOOD_GROUP,
  DEFAULT_SHELF_LIFE,
  FOOD_GROUPS,
  FOOD_GROUP_LABELS,
  isFoodGroup,
  isShelfLifeClass,
  SHELF_LIFE_CLASSES,
  SHELF_LIFE_LABELS,
} from './ingredient-options';

describe('ingredient options', () => {
  it('labels every choice', () => {
    for (const group of FOOD_GROUPS) expect(FOOD_GROUP_LABELS[group]).toMatch(/\w/);
    for (const choice of SHELF_LIFE_CLASSES) expect(SHELF_LIFE_LABELS[choice]).toMatch(/\w/);
  });

  it('defaults to the neutral choices', () => {
    expect(DEFAULT_FOOD_GROUP).toBe('other');
    expect(DEFAULT_SHELF_LIFE).toBe('long_life');
    expect(FOOD_GROUPS).toContain(DEFAULT_FOOD_GROUP);
    expect(SHELF_LIFE_CLASSES).toContain(DEFAULT_SHELF_LIFE);
  });

  it.each([
    ['vegetable', true],
    ['other', true],
    ['nope', false],
    [null, false],
  ])('isFoodGroup(%j) is %s', (value, expected) => {
    expect(isFoodGroup(value)).toBe(expected);
  });

  it.each([
    ['staple', true],
    ['perishable', true],
    ['forever', false],
    [undefined, false],
  ])('isShelfLifeClass(%j) is %s', (value, expected) => {
    expect(isShelfLifeClass(value)).toBe(expected);
  });
});
