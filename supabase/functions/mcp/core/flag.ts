// GENERATED from packages/core/src/ingredients/flag.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

import { readLabel } from './label.ts';
import { cleanLine } from './normalize.ts';
import { isAmbiguousPepper } from './pepper.ts';
import { singularize } from './singular.ts';
import type { FlagReason } from './ingredient-types.ts';
import { UNSUPPORTED_MEASURE_WORDS, normalizeUnit, unitKind } from './units.ts';
import {
  ADVERBS,
  AND_IN_NAME,
  FORM_WORDS,
  LEFTOVER_FUNCTION_WORDS,
  OF_IN_NAME,
  OIL_PROCESS_WORDS,
  PREPARATION_WORDS,
  PRODUCT_PARTICIPLES,
  SHARED_HEAD_MODIFIERS,
  SIZE_WORDS,
} from './words.ts';

/**
 * The "needs review" rule.
 *
 * It reads the original text and the parsed fields. It does not depend on
 * how the parser worked, so it can be applied to any parse result. A line is
 * flagged when at least one reason fires. An empty list means the line is
 * accepted without review.
 */

/** The fields the rule reads. Any `ParsedIngredient` fits. */
export interface FlagInput {
  originalText: string;
  isSectionHeader: boolean;
  quantity: number | null;
  quantityMax: number | null;
  unit: string | null;
  item: string | null;
  /** The note. The alternative check reads it. A parse with no note field is fine. */
  note?: string | null;
}

// Numbers as they look after `cleanLine`: "2", ".5", "1/2", "1 1/2".
const NUM = String.raw`(?:\d+\s+\d+\/\d+|\d+\/\d+|\d*\.?\d+)`;
const APPROX_PREFIX = String.raw`(?:(?:about|approximately|roughly|scant|heaping|heaped|generous)\s+)?`;
const LEADING_QUANTITY = new RegExp(`^${APPROX_PREFIX}${NUM}(?:\\s*(?:-|to|or)\\s*${NUM})?`, 'i');
// A vague amount ("a few", "several") is not a missing quantity: the parser leaves it empty on purpose.
const STARTS_WITH_NUMBER = new RegExp(
  String.raw`^(?:\d|\.\d|(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|half)\s|an?\s+(?!few\b|couple\b|little\b|bit\b|lot\b))`,
  'i',
);
// "(1/2 cup)", "(about 3)", "(3 large)": an amount that sits only inside parentheses.
const PAREN_AMOUNT = new RegExp(
  String.raw`\(\s*(?:(?:about|approximately|approx\.?|roughly|around)\s+)?(${NUM}(?:\s*(?:-|to)\s*${NUM})?)\s*([a-z.]*)`,
  'i',
);

/** The token right after the leading quantity (and any parenthesis), or null. */
function tokenAfterQuantity(line: string): string | null {
  const match = LEADING_QUANTITY.exec(line);
  if (!match) return null;
  const rest = line
    .slice(match[0].length)
    .replace(/^\s*\([^)]*\)/, '')
    .trim();
  return rest.split(/\s+/)[0] || null;
}

function looksLikeUnknownUnit(token: string): boolean {
  if (normalizeUnit(token)) return false;
  // "2 x 400g", "1/2 of a lemon", and "1 lg onion" are not units.
  if (['x', 'of'].includes(token.toLowerCase()) || SIZE_WORDS.has(token.toLowerCase())) {
    return false;
  }
  return (
    /^[a-z]{1,2}\.?$/i.test(token) ||
    /^[a-z]+\.$/i.test(token) ||
    UNSUPPORTED_MEASURE_WORDS.has(token.toLowerCase())
  );
}

/**
 * "2 ears corn": no unit was read, and the item starts with a plural word
 * followed by more words. The first word is likely a unit we do not know.
 * Item names rarely start with a plural modifier ("corn tortillas", "green
 * onions"), so this seldom fires on a correct parse.
 */
function startsWithPluralWord(item: string): boolean {
  const [first, ...rest] = item.split(' ');
  return rest.length > 0 && first !== undefined && singularize(first) !== first;
}

/**
 * True when the only amount on the line is inside parentheses: "Butter (1/2 cup)".
 * The number must be followed by a unit, a size word, or nothing but a whole number.
 */
function hasAmountOnlyInParens(line: string): boolean {
  const match = PAREN_AMOUNT.exec(line);
  if (!match) return false;
  const word = (match[2] ?? '').toLowerCase().replace(/\.$/, '');
  if (word === '') return /^[\d.]+(?:\s*(?:-|to)\s*[\d.]+)?$/.test(match[1] ?? '');
  return normalizeUnit(word) !== null || SIZE_WORDS.has(word);
}

/**
 * The item holds more than one choice: "butter or oil", "salt and/or pepper",
 * "lemon/lime". A choice that the parser moved to the note does not count.
 */
function itemHasAlternative(item: string): boolean {
  return /\b(?:or|and\/or)\b/i.test(item) || /[a-z]\/[a-z]/i.test(item);
}

/** Words that start an "or ..." phrase in a note that is not a second ingredient. */
const NOT_A_CHOICE: ReadonlySet<string> = new Set([
  'to',
  'as',
  'if',
  'for',
  'with',
  'plus',
  'more',
  'less',
  'extra',
  'use',
  'add',
  'a',
  'an',
  'the',
  'some',
  'any',
  'your',
  'you',
]);

/**
 * The parser moved a choice to the note ("honey or maple syrup" gives the
 * item "honey" and the note "or maple syrup"). That is right when the first
 * option stands alone. It is wrong when the first option is a modifier of the
 * noun in the second ("chicken or vegetable broth"). A lone-word item with a
 * two-word second option, or a lone modifier as the item, may be the second
 * case, so a person should check it.
 */
function choiceMayShareNoun(item: string, note: string | null | undefined): boolean {
  if (item.includes(' ')) return false;
  if (SHARED_HEAD_MODIFIERS.has(item)) return /(?:^|, )or\b/.test(note ?? '');
  for (const match of (note ?? '')
    .toLowerCase()
    .matchAll(/(?:^|, )or ([a-z'-]+) ([a-z'-]+)(?=,|$)/g)) {
    if (!NOT_A_CHOICE.has(match[1] as string)) return true;
  }
  return false;
}

const STRAY_SYMBOL = /[()[\]{}*+:;"!?#$@<>=|\\]/;
/** A word that ends in "ed", with at least three letters before it and no "e" in front of "ed". */
const PARTICIPLE = /^[a-z]{3,}[^e]ed$/;

/**
 * The words in the item that look like a note the parser did not move. A word
 * counts when it is
 *
 * - a stray symbol such as a bracket or a star,
 * - a preparation word from the data list (a form word such as "diced" does
 *   not count, because a product form stays in the item),
 * - an adverb such as "finely" ("freshly" does not count: "freshly ground"),
 * - a word such as "to", "for", "with", or "of" (except "of" in "cream of
 *   tartar" and similar names), or
 * - a word that ends in "ed" and is not a product word from the data list:
 *   "snipped", "wilted". The last part of a hyphenated word is the one tested.
 */
export function leftoverWords(item: string): string[] {
  const found: string[] = [];
  const words = item.toLowerCase().split(' ').filter(Boolean);
  // "toasted sesame oil" is a product name. See OIL_PROCESS_WORDS.
  const oilName = /^oils?$/.test(words[words.length - 1] ?? '');
  words.forEach((word, i) => {
    const plain = word.replace(/^[^a-z]+|[^a-z]+$/g, '');
    const part = plain.split('-').pop() ?? plain;
    const isParticiple =
      PARTICIPLE.test(part) &&
      !FORM_WORDS.has(part) &&
      !PREPARATION_WORDS.has(part) &&
      !PRODUCT_PARTICIPLES.has(part);
    const isFunction =
      LEFTOVER_FUNCTION_WORDS.has(plain) || (plain === 'of' && !OF_IN_NAME.has(words[i - 1] ?? ''));
    if (
      STRAY_SYMBOL.test(word) ||
      (PREPARATION_WORDS.has(plain) &&
        !FORM_WORDS.has(plain) &&
        !(oilName && OIL_PROCESS_WORDS.has(plain))) ||
      (ADVERBS.has(plain) && plain !== 'freshly') ||
      isFunction ||
      isParticiple
    ) {
      found.push(word);
    }
  });
  return found;
}

/** "salt and pepper" holds two ingredients. "half and half" is one. */
function itemHasSeveral(item: string): boolean {
  if (!/\b(?:and|&)\b/i.test(item)) return false;
  const text = item.toLowerCase();
  return !AND_IN_NAME.some((phrase) => text.includes(phrase));
}

/** A range that runs backwards, or an amount that is zero or less. */
function hasImpossibleQuantity({ quantity, quantityMax }: FlagInput): boolean {
  if (quantity === null) return quantityMax !== null;
  if (!Number.isFinite(quantity) || quantity <= 0) return true;
  return quantityMax !== null && (!Number.isFinite(quantityMax) || quantityMax < quantity);
}

/** "1 lb 2 oz": two amounts in a row, both weights or both volumes. */
function hasStackedAmounts(line: string): boolean {
  const pattern = new RegExp(`${NUM}\\s*([a-z]+)\\.?\\s+${NUM}\\s*([a-z]+)`, 'gi');
  for (const match of line.matchAll(pattern)) {
    const first = unitKind(normalizeUnit(match[1]));
    const second = unitKind(normalizeUnit(match[2]));
    if (first && first === second && (first === 'weight' || first === 'volume')) return true;
  }
  return false;
}

export function flagReasons(parsed: FlagInput): FlagReason[] {
  if (parsed.isSectionHeader) return [];
  const reasons: FlagReason[] = [];
  const line = cleanLine(parsed.originalText);

  if (!parsed.item) reasons.push('no-item');
  if (parsed.item && /\d/.test(parsed.item)) reasons.push('digit-in-item');
  if (hasImpossibleQuantity(parsed)) reasons.push('bad-quantity');
  if (parsed.quantity === null && (STARTS_WITH_NUMBER.test(line) || hasAmountOnlyInParens(line))) {
    reasons.push('quantity-missing');
  }
  if (parsed.unit === null && parsed.quantity !== null) {
    const token = tokenAfterQuantity(line);
    if (
      (token && looksLikeUnknownUnit(token)) ||
      (parsed.item && startsWithPluralWord(parsed.item))
    ) {
      reasons.push('unknown-unit');
    }
  }
  if (
    parsed.item &&
    (itemHasAlternative(parsed.item) ||
      choiceMayShareNoun(parsed.item, parsed.note) ||
      isAmbiguousPepper({ ...parsed, note: parsed.note ?? null }))
  ) {
    reasons.push('alternative');
  }
  if ((parsed.item && itemHasSeveral(parsed.item)) || readLabel(line)?.list) {
    reasons.push('multi-item');
  }
  const plusAmount = new RegExp(String.raw`\bplus\s+${NUM}|\+\s*${NUM}`, 'i');
  if (plusAmount.test(line) || hasStackedAmounts(line)) reasons.push('compound-amount');
  if (parsed.item && leftoverWords(parsed.item).length > 0) reasons.push('leftover-words');
  return reasons;
}

export const needsReview = (parsed: FlagInput): boolean => flagReasons(parsed).length > 0;
