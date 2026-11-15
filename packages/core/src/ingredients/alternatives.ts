/**
 * Inline alternatives: "butter or oil", "fresh or frozen peas". The first
 * option is the item. The rest goes to the note, so the line needs no review
 * when the first option reads cleanly.
 */
import { lower } from './measure';
import { SHARED_HEAD_MODIFIERS } from './words';

export interface Alternative {
  /** The first option, with a shared noun when the first option is a lone modifier. */
  item: string;
  /** "or" and the rest of the choice, as written. */
  note: string;
}

/**
 * Split the item text at the first standalone "or". Returns null when there
 * is no choice. A lone modifier before "or" shares the words after the
 * modifier in the second option: "red or yukon potatoes" is the item
 * "red potatoes" with the note "or yukon potatoes". Any other first option is
 * the item as written: "honey or maple syrup" is "honey".
 */
export function splitAlternative(itemText: string): Alternative | null {
  const words = itemText.split(' ').filter(Boolean);
  const at = words.findIndex((word, i) => i > 0 && i < words.length - 1 && lower(word) === 'or');
  if (at === -1) return null;
  const first = words.slice(0, at);
  const rest = words.slice(at + 1);
  const shares =
    first.length === 1 && SHARED_HEAD_MODIFIERS.has(lower(first[0])) && rest.length >= 2;
  const item = shares ? [...first, ...rest.slice(1)] : first;
  return { item: item.join(' '), note: `or ${rest.join(' ')}` };
}
