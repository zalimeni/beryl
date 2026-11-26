// GENERATED from packages/core/src/ingredients/notes.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

/** Moving words and groups out of the item and into the note. */
import { isParen, lower, parenText, parseMeasure } from './measure.ts';
import type { PackageSize } from './ingredient-types.ts';
import {
  ADVERBS,
  AFTER_ADVERBS,
  FORM_WORDS,
  HOT_PRODUCT_WORDS,
  OIL_PROCESS_WORDS,
  PREPARATION_WORDS,
  PRODUCT_PHRASES,
  SIZE_WORDS,
  TRAILING_NOTE,
} from './words.ts';

/** What the parser has collected besides the amount and the item. */
export interface Draft {
  notes: string[];
  packageSize: PackageSize | null;
  /** The unit as written, so a unit word that is also an item (cloves) can become the item. */
  unitWord?: string;
}

/**
 * Where a parenthetical group sits, which decides what a number in it means.
 *
 * - `before-unit`: between the amount and the unit. A size is the package
 *   size ("1 (14 oz) can", "1 large (200 g) potato").
 * - `after-container`: after a container unit ("1 can (15 oz)"). A size is
 *   the package size.
 * - `after-unit`: after a measuring unit ("1 cup (240 ml)"). A number is an
 *   equal amount, so it is dropped.
 * - `item`: after or inside the item. Everything stays in the note.
 */
export type ParenMode = 'before-unit' | 'after-container' | 'after-unit' | 'item';

/** Read one parenthetical group into the draft. */
function takeParen(token: string, draft: Draft, mode: ParenMode): void {
  const inner = parenText(token);
  if (!inner) return;
  if (!/\d/.test(inner)) {
    draft.notes.push(inner);
    return;
  }
  if (mode === 'after-unit') return;
  const measure = mode === 'item' ? null : parseMeasure(inner);
  if (measure && draft.packageSize === null) {
    draft.packageSize = { quantity: measure.quantity, unit: measure.unit };
    if (measure.range) draft.notes.push(inner);
    return;
  }
  if (!measure) draft.notes.push(inner);
}

/** Read consecutive parenthetical groups starting at `start`. Returns the next index. */
export function takeParens(
  tokens: readonly string[],
  start: number,
  draft: Draft,
  mode: ParenMode,
): number {
  let i = start;
  while (isParen(tokens[i])) {
    takeParen(tokens[i] as string, draft, mode);
    i += 1;
  }
  return i;
}

export const isLeadingNote = (word: string): boolean =>
  PREPARATION_WORDS.has(lower(word)) || SIZE_WORDS.has(lower(word));

/** A leading word that goes to the note. "hot" does, unless it starts a product name. */
function movesToNote(word: string, next: string): boolean {
  if (word === 'hot') return !HOT_PRODUCT_WORDS.has(next);
  return SIZE_WORDS.has(word) || PREPARATION_WORDS.has(word);
}

/** True when the words at `i` start a product name such as "crushed red pepper". */
function startsProductPhrase(tokens: readonly string[], i: number): boolean {
  return PRODUCT_PHRASES.some((phrase) => {
    const words = phrase.split(' ');
    return words.every((word, offset) => lower(tokens[i + offset]) === word);
  });
}

/** "toasted sesame oil": the word at `i` names how the oil in the rest of the words was made. */
function namesAnOil(tokens: readonly string[], i: number): boolean {
  if (!OIL_PROCESS_WORDS.has(lower(tokens[i]))) return false;
  const words = tokens.slice(i + 1).filter((token) => !isParen(token));
  return /^oils?$/.test(lower(words[words.length - 1]).replace(/[^a-z]/g, ''));
}

/**
 * Move leading size and preparation words into the note. Returns the new
 * index. With `keepForms` (the line has a container or package size), a
 * form word stays in the item: "1 can diced tomatoes".
 */
export function takeLeadingNotes(
  tokens: readonly string[],
  start: number,
  draft: Draft,
  keepForms: boolean,
): number {
  let i = start;
  for (;;) {
    const word = lower(tokens[i]);
    const next = lower(tokens[i + 1]);
    const prepared = ADVERBS.has(word) && PREPARATION_WORDS.has(next);
    const head = prepared ? next : word;
    if (startsProductPhrase(tokens, prepared ? i + 1 : i) && FORM_WORDS.has(head)) return i;
    if (keepForms && FORM_WORDS.has(head)) return i;
    if (namesAnOil(tokens, i)) return i;
    if (movesToNote(word, next)) {
      draft.notes.push(word);
      i += 1;
    } else if (prepared) {
      draft.notes.push(`${word} ${next}`);
      i += 2;
    } else if (word === 'and' && i > start && (PREPARATION_WORDS.has(next) || ADVERBS.has(next))) {
      // "peeled and diced": keep the pair together in the note.
      const last = draft.notes.pop() ?? '';
      draft.notes.push(`${last} and ${next}`);
      i += 2;
    } else {
      return i;
    }
  }
}

/** The first index of a preparation run at the end of `words`, or the length when there is none. */
function trailingPrepStart(words: readonly string[]): number {
  const isStrip = (word: string): boolean =>
    PREPARATION_WORDS.has(word) || ADVERBS.has(word) || AFTER_ADVERBS.has(word) || word === 'and';
  let start = words.length;
  while (start > 1 && isStrip(lower(words[start - 1]))) start -= 1;
  // Trim the front: the run starts with a preparation word or an adverb, never "and".
  while (start < words.length && lower(words[start]) === 'and') start += 1;
  const run = words.slice(start).map(lower);
  const last = run[run.length - 1];
  const endsRight = last !== undefined && (PREPARATION_WORDS.has(last) || AFTER_ADVERBS.has(last));
  const hasPrep = run.some((word) => PREPARATION_WORDS.has(word));
  return endsRight && hasPrep ? start : words.length;
}

/** True when the word before a final "and" is a preparation word: "scrubbed and". */
function prepBeforeAnd(text: string): boolean {
  const words = text.split(' ').filter(Boolean);
  return PREPARATION_WORDS.has(lower(words[words.length - 2]));
}

/**
 * Move closing phrases ("to taste", "for serving", "at room temperature")
 * and preparation words ("2 cloves garlic minced") out of the item text.
 * Returns the item text. Notes are added in reading order.
 */
export function takeTrailingNotes(itemText: string, draft: Draft): string {
  const found: string[] = [];
  let text = itemText;
  let joinNext = false;
  for (let guard = 0; guard < 6; guard += 1) {
    const phrase = TRAILING_NOTE.exec(text);
    if (phrase) {
      found.unshift(phrase[1] as string);
      text = text.slice(0, phrase.index);
      joinNext = /\sand$/i.test(text) && prepBeforeAnd(text);
      if (joinNext) text = text.replace(/\s+and$/i, '');
      continue;
    }
    const words = text.split(' ').filter(Boolean);
    const start = trailingPrepStart(words);
    if (start === words.length) break;
    const run = words.slice(start).join(' ');
    if (joinNext && found.length) found[0] = `${run} and ${found[0] as string}`;
    else found.unshift(run);
    joinNext = false;
    text = words.slice(0, start).join(' ');
  }
  draft.notes.push(...found);
  return text;
}
