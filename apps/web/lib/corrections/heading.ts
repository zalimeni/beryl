// Turn the text of a line into a section heading line. Pure.
//
// A heading is not a row of `recipe_ingredients`: it is the `section` of the
// lines after it. The editor's text holds it as a heading line ("Sauce:"), and
// the parser reads it back. So a line becomes a heading by being written as
// one, and saving the recipe does the rest.

import { parseIngredientLine } from '@beryl/core';
import { sectionHeaderLine } from '../recipes/ingredients-text';

/** The longest section name. A name is a short label, not a sentence. */
export const HEADING_MAX = 60;

/**
 * The heading line for this text, or null when the text cannot be one. Text
 * the parser already reads as a heading is kept as it is. Other short text
 * ("For the sauce", "Topping") is written as "Name:" and checked against the
 * parser, so it reads back as the same section.
 */
export function headingLine(text: string): string | null {
  const trimmed = text.trim();
  if (/[\n\r]/.test(trimmed)) return null;
  if (parseIngredientLine(trimmed).isSectionHeader) return trimmed;
  const name = trimmed
    .replace(/[:：]\s*$/, '')
    .replace(/^for\s+the\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  if (name === '' || [...name].length > HEADING_MAX) return null;
  const line = sectionHeaderLine(name);
  const parsed = parseIngredientLine(line);
  return parsed.isSectionHeader && parsed.section === name ? line : null;
}
