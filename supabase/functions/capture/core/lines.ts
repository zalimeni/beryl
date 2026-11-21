// GENERATED from packages/core/src/recipe-import/lines.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// Ingredient lines and steps from a Recipe node.

import { htmlToLines, textOf } from './html-text.ts';
import { hasType, isObject, own } from './json.ts';
import { LIMITS, limitList, type LimitedList } from './limits.ts';
import type { JsonObject } from './import-types.ts';

const MAX_DEPTH = 6;

/** Text from a string, or from an object that has `text` or `name`. */
function itemText(value: unknown): string {
  if (isObject(value)) return textOf(own(value, 'text')) || textOf(own(value, 'name'));
  return textOf(value);
}

/** Lazily map entries, so a huge list is only read as far as the limits need. */
function* mapEntries(
  values: readonly unknown[],
  read: (value: unknown) => string,
): Generator<string> {
  for (const value of values) yield read(value);
}

/**
 * The ingredient lines. `recipeIngredient` is the current property and
 * `ingredients` is the old one. A single string is split on line breaks.
 * At most 100 lines of 300 characters are kept.
 */
export function ingredientLines(node: JsonObject): LimitedList {
  for (const key of ['recipeIngredient', 'ingredients']) {
    const value = own(node, key);
    const texts =
      typeof value === 'string'
        ? htmlToLines(value)
        : Array.isArray(value)
          ? mapEntries(value, itemText)
          : [];
    const list = limitList(texts, LIMITS.ingredientLines, LIMITS.ingredientLine);
    if (list.items.length > 0) return list;
  }
  return { items: [], dropped: false, shortened: false };
}

/**
 * The steps, in order, one per entry. At most 100 steps of 2000 characters
 * are kept.
 *
 * `recipeInstructions` may be one string, a list of strings, `HowToStep`
 * objects, or `HowToSection` objects that hold steps. Sections are flattened.
 *
 * Section names are dropped. A step such as "Whisk until smooth" reads well
 * without "Sauce:" in front, the ingredients keep their own sections, and a
 * prefix on every step would be noise. If a section has a name and no steps,
 * the name is not kept either.
 *
 * Only a single top-level string is split into several steps (on line breaks
 * and list or paragraph tags). Any other step is kept as one line.
 */
export function flattenInstructions(value: unknown): LimitedList {
  if (typeof value === 'string') {
    return limitList(htmlToLines(value), LIMITS.steps, LIMITS.step);
  }
  return limitList(walkSteps(value, 0), LIMITS.steps, LIMITS.step);
}

function* walkSteps(value: unknown, depth: number): Generator<string> {
  if (depth > MAX_DEPTH) return;
  if (Array.isArray(value)) {
    for (const item of value) yield* walkSteps(item, depth + 1);
    return;
  }
  if (typeof value === 'string') {
    yield textOf(value);
    return;
  }
  if (!isObject(value)) return;

  const text = textOf(own(value, 'text'));
  const children = own(value, 'itemListElement');
  if (children !== undefined && (hasType(value, 'HowToSection') || text === '')) {
    yield* walkSteps(children, depth + 1);
    return;
  }
  yield text || textOf(own(value, 'name'));
}
