// Choices for a new canonical ingredient, with plain-word labels. Pure.

import type { FoodGroup, ShelfLifeClass } from '../supabase/types/attention';

export const FOOD_GROUPS = [
  'vegetable',
  'fruit',
  'grain',
  'protein',
  'dairy',
  'legume',
  'nut_seed',
  'fat_oil',
  'herb_spice',
  'sweetener',
  'condiment',
  'beverage',
  'other',
] as const satisfies readonly FoodGroup[];

export const SHELF_LIFE_CLASSES = [
  'staple',
  'long_life',
  'perishable',
] as const satisfies readonly ShelfLifeClass[];

// Fail to compile if a database enum gains a value these lists lack.
type UnlistedGroup = Exclude<FoodGroup, (typeof FOOD_GROUPS)[number]>;
type UnlistedShelfLife = Exclude<ShelfLifeClass, (typeof SHELF_LIFE_CLASSES)[number]>;
export const ALL_INGREDIENT_OPTIONS_LISTED: [UnlistedGroup | UnlistedShelfLife] extends [never]
  ? true
  : false = true;

export const FOOD_GROUP_LABELS: Readonly<Record<FoodGroup, string>> = {
  vegetable: 'Vegetable',
  fruit: 'Fruit',
  grain: 'Grain',
  protein: 'Protein',
  dairy: 'Dairy',
  legume: 'Legume',
  nut_seed: 'Nut or seed',
  fat_oil: 'Fat or oil',
  herb_spice: 'Herb or spice',
  sweetener: 'Sweetener',
  condiment: 'Condiment',
  beverage: 'Beverage',
  other: 'Other',
};

export const SHELF_LIFE_LABELS: Readonly<Record<ShelfLifeClass, string>> = {
  staple: 'Always on hand',
  long_life: 'Keeps for weeks',
  perishable: 'Spoils soon',
};

/** The database defaults. They claim nothing about the ingredient. */
export const DEFAULT_FOOD_GROUP: FoodGroup = 'other';
export const DEFAULT_SHELF_LIFE: ShelfLifeClass = 'long_life';

export function isFoodGroup(value: unknown): value is FoodGroup {
  return typeof value === 'string' && (FOOD_GROUPS as readonly string[]).includes(value);
}

export function isShelfLifeClass(value: unknown): value is ShelfLifeClass {
  return typeof value === 'string' && (SHELF_LIFE_CLASSES as readonly string[]).includes(value);
}
