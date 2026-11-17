import { describe, expect, it } from 'vitest';
import { isEquipmentItem } from './equipment';
import { parseIngredientLine } from './parse';
import { toRecipeIngredientRows } from './rows';

describe('isEquipmentItem', () => {
  it.each([
    'saucepan',
    'large saucepan',
    'spatula',
    'kitchen twine',
    "butcher's string",
    'baking paper',
    'parchment paper',
    'aluminium foil',
    'frying pan',
    'bamboo skewers',
    'toothpicks',
    'tongs',
    'square oven proof dish',
    'baking tray',
    'loaf tin',
    'wooden spoon',
    'mixing bowl',
    'string',
  ])('%s is equipment', (item) => {
    expect(isEquipmentItem(item)).toBe(true);
  });

  it.each([
    'rice paper',
    'string cheese',
    'string bean',
    'pan spray',
    'tin of tomatoes',
    'tomato',
    'butter',
    'sheet gelatin',
    'dish soap',
    'bowl cooked rice',
    'foil-wrapped butter',
    'spoon bread',
    'fork-tender beef',
    'whisky',
    'pot roast',
  ])('%s is food', (item) => {
    expect(isEquipmentItem(item)).toBe(false);
  });

  it('is false for no item', () => {
    expect(isEquipmentItem(null)).toBe(false);
  });
});

describe('equipment lines in rows', () => {
  const none = { id: null, method: 'none' as const };

  it.each([
    ['Large Saucepan', 'saucepan'],
    ['Kitchen twine, for trussing', 'kitchen twine'],
    ['2 sheets baking paper', 'baking paper'],
  ])('%s is flagged as equipment and not as unmatched', (raw) => {
    const [row] = toRecipeIngredientRows([parseIngredientLine(raw)], [none]);
    expect(row?.needs_review).toBe(true);
    expect(row?.canonical_ingredient_id).toBeNull();
    // A later catalog match must not clear the flag.
    expect(row?.flag_only_unmatched).toBe(false);
  });
});
