// GENERATED from packages/core/src/ingredients/pepper.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

import type { ParsedIngredient } from './ingredient-types.ts';
import { FORM_WORDS, PREPARATION_WORDS, SIZE_WORDS } from './words.ts';

/**
 * "pepper" names two foods: the spice and the vegetable. The catalog maps
 * the word `pepper` to black pepper, so the parser looks at how the line
 * counts it before the matcher sees it (issue #439).
 *
 * - A spoon, a pinch, a dash, no amount at all, or a spice word in the note
 *   ("ground", "cracked", "to taste") stays `pepper`: black pepper.
 * - A plural ("3 peppers, sliced") or a size or preparation word in the note
 *   ("1 large pepper", "1 pepper, diced") is a `bell pepper`.
 * - A bare count ("1 pepper") stays `pepper` and the flag rule flags it, so a
 *   person picks. See `isAmbiguousPepper`.
 *
 * A colour or `bell` in front ("red pepper", "yellow bell pepper") is not
 * handled here. Those names are in the catalog.
 */

const SPOON_UNITS: ReadonlySet<string> = new Set([
  'tsp',
  'tbsp',
  'dsp',
  'pinch',
  'dash',
  'smidgen',
]);

const SPICE_NOTE =
  /\b(?:ground|cracked|black|coarse|coarsely|fresh|freshly|to taste|grind|grinds)\b/i;

const VEGETABLE_WORDS: ReadonlySet<string> = new Set([
  ...SIZE_WORDS,
  ...PREPARATION_WORDS,
  ...FORM_WORDS,
  'seeded',
  'deseeded',
  'cored',
]);

const hasVegetableNote = (note: string | null): boolean =>
  note !== null &&
  note
    .toLowerCase()
    .split(/[^a-z-]+/)
    .some((word) => VEGETABLE_WORDS.has(word));

/** True when the line is the spice by its unit, its missing amount, or a spice word. */
function readsAsSpice(parsed: Pick<ParsedIngredient, 'quantity' | 'unit' | 'note'>): boolean {
  if (parsed.unit !== null) return SPOON_UNITS.has(parsed.unit);
  if (parsed.quantity === null) return true;
  return parsed.note !== null && SPICE_NOTE.test(parsed.note);
}

/** Settle a line whose item is the bare word `pepper`. Other lines pass through. */
export function resolvePepper(parsed: ParsedIngredient): ParsedIngredient {
  if (parsed.item !== 'pepper' || readsAsSpice(parsed)) return parsed;
  const plural = /\bpeppers\b/i.test(parsed.originalText);
  return plural || hasVegetableNote(parsed.note) ? { ...parsed, item: 'bell pepper' } : parsed;
}

/**
 * A counted `pepper` with no sign of which food it is: "1 pepper". The flag
 * rule flags it, because the catalog would otherwise pick black pepper.
 */
export function isAmbiguousPepper(
  parsed: Pick<ParsedIngredient, 'item' | 'quantity' | 'unit' | 'note'>,
): boolean {
  return (
    parsed.item === 'pepper' &&
    parsed.quantity !== null &&
    parsed.unit === null &&
    !readsAsSpice(parsed)
  );
}
