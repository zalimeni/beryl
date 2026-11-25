// GENERATED from packages/core/src/ingredients/equipment.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

import { singularize } from './singular.ts';

/**
 * Kitchen equipment that turns up in ingredient lists ("Kitchen twine, for
 * trussing", "Large saucepan"). It is not food and never belongs on a
 * grocery list. The lists are generic: no brands, nothing from a household.
 * Pure.
 */

/** Words that describe size, shape, or material and say nothing about the item. */
const DESCRIPTORS: ReadonlySet<string> = new Set([
  'large',
  'small',
  'medium',
  'big',
  'deep',
  'shallow',
  'heavy',
  'heavy-bottomed',
  'sturdy',
  'sharp',
  'square',
  'round',
  'rectangular',
  'metal',
  'wooden',
  'bamboo',
  'metallic',
  'non-stick',
  'nonstick',
  'cast-iron',
  'stainless',
  'steel',
  'glass',
  'plastic',
  'silicone',
  'disposable',
  'long',
  'short',
  'new',
  'clean',
]);

/** A last word that names equipment in any phrase: "frying pan", "bamboo skewer". */
const EQUIPMENT_HEADS: ReadonlySet<string> = new Set([
  'saucepan',
  'saucepot',
  'stockpot',
  'skillet',
  'wok',
  'pan',
  'spatula',
  'whisk',
  'ladle',
  'tong',
  'tongs',
  'skewer',
  'toothpick',
  'twine',
  'foil',
  'ramekin',
  'colander',
  'sieve',
  'strainer',
  'thermometer',
  'blender',
  'grater',
  'peeler',
  'masher',
  'sifter',
  'zester',
  'cheesecloth',
  'muslin',
  'knife',
  'spoon',
  'fork',
  'scissor',
  'scissors',
  'cutter',
  'timer',
  'mold',
  'mould',
]);

/**
 * Whole names that are equipment. A last word such as "paper", "tin", or
 * "dish" is too ambiguous alone ("rice paper", "tin of tomatoes"), so these
 * are matched as the full name, after size and material words are dropped.
 */
const EQUIPMENT_NAMES: ReadonlySet<string> = new Set([
  'pot',
  'tin',
  'tray',
  'dish',
  'bowl',
  'rack',
  'string',
  'twine',
  'parchment',
  'kitchen string',
  'cooking string',
  "butcher's string",
  'butchers string',
  "butcher's twine",
  'butchers twine',
  'cotton string',
  'baking paper',
  'baking parchment',
  'parchment paper',
  'greaseproof paper',
  'grease proof paper',
  'wax paper',
  'waxed paper',
  'kitchen paper',
  'kitchen roll',
  'kitchen towel',
  'paper towel',
  'paper towels',
  'cling film',
  'cling wrap',
  'plastic wrap',
  'plastic bag',
  'freezer bag',
  'baking tray',
  'baking sheet',
  'cookie sheet',
  'sheet pan',
  'roasting tin',
  'roasting tray',
  'baking tin',
  'cake tin',
  'loaf tin',
  'muffin tin',
  'tart tin',
  'baking dish',
  'oven proof dish',
  'ovenproof dish',
  'oven-proof dish',
  'oven safe dish',
  'casserole dish',
  'pie dish',
  'gratin dish',
  'souffle dish',
  'serving dish',
  'mixing bowl',
  'serving bowl',
  'wire rack',
  'cooling rack',
  'rolling pin',
  'pastry brush',
  'basting brush',
  'dutch oven',
  'slow cooker',
  'pressure cooker',
  'food processor',
  'stand mixer',
  'electric mixer',
  'hand mixer',
  'oven mitt',
  'cocktail stick',
  'ice cube tray',
  'wooden spoon',
  'measuring cup',
  'measuring spoon',
  'kitchen scale',
]);

/** Lowercase, collapse spaces, and drop leading size and material words. */
function coreName(item: string): string[] {
  const words = item.toLowerCase().replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  while (words.length > 1 && DESCRIPTORS.has(words[0] as string)) words.shift();
  return words;
}

/**
 * True when a parsed item names kitchen equipment instead of food:
 * "saucepan", "large saucepan", "kitchen twine", "baking paper",
 * "square oven proof dish". Food that shares a word does not count:
 * "rice paper", "string cheese", "pan spray".
 */
export function isEquipmentItem(item: string | null): boolean {
  if (item === null) return false;
  const words = coreName(item);
  if (words.length === 0) return false;
  const last = words[words.length - 1] as string;
  const name = words.join(' ');
  const singular = [...words.slice(0, -1), singularize(last)].join(' ');
  return (
    EQUIPMENT_NAMES.has(name) ||
    EQUIPMENT_NAMES.has(singular) ||
    EQUIPMENT_HEADS.has(last) ||
    EQUIPMENT_HEADS.has(singularize(last))
  );
}
