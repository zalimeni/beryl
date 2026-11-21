// GENERATED from packages/core/src/ingredients/commas.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

/**
 * Commas that do not end the item. A comma between two describing words
 * joins them: "boneless, skinless chicken", "1 lb small, waxy potatoes",
 * "1/2 cup dry, unoaked white wine". Any other comma outside parentheses
 * ends the item, and the rest of the line is a note.
 */
import { lower } from './measure.ts';
import { isLeadingNote } from './notes.ts';
import { normalizeUnit } from './units.ts';
import { ADVERBS, APPROX_WORDS, COORDINATE_ADJECTIVES, NOTE_STARTERS } from './words.ts';

/** A plain word that can start the rest of an item, not a note. */
function startsItem(word: string): boolean {
  return (
    /^[a-z][a-z'-]*$/.test(word) &&
    !isLeadingNote(word) &&
    !ADVERBS.has(word) &&
    !APPROX_WORDS.has(word) &&
    !NOTE_STARTERS.has(word)
  );
}

/** True when the comma at `commaAt` joins two describing words before the item name. */
export function joinsDescriptors(text: string, commaAt: number): boolean {
  const beforeWords = text.slice(0, commaAt).trim().split(' ');
  const before = lower(beforeWords.pop());
  const previous = beforeWords.pop() ?? '';
  const [first, ...rest] = text
    .slice(commaAt + 1)
    .trim()
    .split(' ')
    .map((word) => lower(word).replace(/,$/, ''));
  const named = rest.some((word) => word !== '' && !isLeadingNote(word));
  if (isLeadingNote(before) && isLeadingNote(first ?? '')) return named;
  // "1 lb small, waxy potatoes": one describing word right after the amount, then more words.
  const afterAmount = /\d/.test(previous) || normalizeUnit(previous) !== null;
  const describes = isLeadingNote(before) || COORDINATE_ADJECTIVES.has(before);
  return afterAmount && describes && startsItem(first ?? '') && named;
}

/** The text with every joining comma at the top level turned into a space. */
export function joinDescriptorCommas(text: string): string {
  let depth = 0;
  let out = '';
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at] as string;
    if (char === '(') depth += 1;
    else if (char === ')') depth = Math.max(0, depth - 1);
    out += char === ',' && depth === 0 && joinsDescriptors(text, at) ? ' ' : char;
  }
  return out;
}
