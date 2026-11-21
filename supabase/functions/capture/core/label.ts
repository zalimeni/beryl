// GENERATED from packages/core/src/ingredients/label.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

/**
 * A label in front of a line: "Sauce: 2 tbsp soy sauce", "Spices: cumin,
 * paprika, salt". One ingredient behind a label is read as that ingredient,
 * and the label goes to the note. Several ingredients behind a label are
 * not split. The line is flagged.
 */
import { joinDescriptorCommas } from './commas.ts';
import { lower, splitSegments } from './measure.ts';
import { collapseSpace } from './normalize.ts';
import { ADVERBS, PREPARATION_WORDS, TRAILING_NOTE } from './words.ts';

const LABEL = /^([a-z][a-z '&-]{1,30}):\s+(\S.*)$/i;
const MAX_LABEL_WORDS = 3;

export interface Label {
  /** The label, lowercase, without a leading "for the". */
  name: string;
  /** The text after the colon. */
  rest: string;
  /** More than one ingredient follows the label. */
  list: boolean;
}

/** A part such as "optional", "for garnish", or "chopped" is a note, not another ingredient. */
function isNotePart(part: string): boolean {
  const first = lower(part.split(' ')[0]);
  if (PREPARATION_WORDS.has(first) || ADVERBS.has(first)) return true;
  return TRAILING_NOTE.exec(` ${part}`)?.index === 0;
}

/** Read the label of a cleaned line, or null when the line has none. */
export function readLabel(text: string): Label | null {
  const match = LABEL.exec(text);
  if (!match) return null;
  const words = collapseSpace(match[1] as string).toLowerCase();
  if (words.split(' ').length > MAX_LABEL_WORDS) return null;
  const rest = match[2] as string;
  const [, ...later] = splitSegments(joinDescriptorCommas(rest));
  return {
    name: words.replace(/^for\s+(?:the\s+)?/, ''),
    rest,
    list: later.some((part) => part !== '' && !isNotePart(part)),
  };
}
