// GENERATED from packages/core/src/ingredients/alternatives.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

/**
 * Inline alternatives: "butter or oil", "fresh or frozen peas". The first
 * option is the item. The rest goes to the note, so the line needs no review
 * when the first option reads cleanly.
 */
import { lower } from './measure.ts';
import { SHARED_HEAD_MODIFIERS } from './words.ts';

export interface Alternative {
  /** The first option, with a shared noun when the first option is a lone modifier. */
  item: string;
  /** "or" and the rest of the choice, as written. */
  note: string;
}

export interface AlternativeContext {
  /** The item text starts the line, so a capital letter there says nothing. */
  atLineStart: boolean;
}

const capitalised = (word: string): boolean => /^[A-Z]/.test(word);

/**
 * The first option is a name written with capitals in the middle of a line,
 * such as a variety, a brand, or a place ("Roma", "Granny Smith", "Dijon"),
 * and the second option ends in a plain lowercase noun. Such a name rarely
 * stands alone, so the noun belongs to both options: "Roma or plum
 * tomatoes" is Roma tomatoes. A capital at the start of the line, a title
 * case line ("Honey Or Maple Syrup"), or a second option of one word does
 * not count.
 */
function namedFirstOption(
  first: readonly string[],
  or: string,
  rest: readonly string[],
  { atLineStart }: AlternativeContext,
): boolean {
  const noun = rest[rest.length - 1] ?? '';
  return (
    !atLineStart &&
    or === 'or' &&
    rest.length >= 2 &&
    first.every(capitalised) &&
    /^[a-z]/.test(noun) &&
    !first.some((word) => lower(word) === lower(noun))
  );
}

/**
 * Split the item text at the first standalone "or". Returns null when there
 * is no choice. A lone modifier before "or" shares the words after the
 * modifier in the second option: "red or yukon potatoes" is the item
 * "red potatoes" with the note "or yukon potatoes". A capitalised name
 * before "or" shares the last word: "Roma or plum tomatoes" is "Roma
 * tomatoes". Any other first option is the item as written: "honey or maple
 * syrup" is "honey".
 */
export function splitAlternative(
  itemText: string,
  context: AlternativeContext = { atLineStart: true },
): Alternative | null {
  const words = itemText.split(' ').filter(Boolean);
  const at = words.findIndex((word, i) => i > 0 && i < words.length - 1 && lower(word) === 'or');
  if (at === -1) return null;
  const first = words.slice(0, at);
  const rest = words.slice(at + 1);
  const sharesModifier =
    first.length === 1 && SHARED_HEAD_MODIFIERS.has(lower(first[0])) && rest.length >= 2;
  const item = sharesModifier
    ? [...first, ...rest.slice(1)]
    : namedFirstOption(first, words[at] as string, rest, context)
      ? [...first, rest[rest.length - 1] as string]
      : first;
  return { item: item.join(' '), note: `or ${rest.join(' ')}` };
}
