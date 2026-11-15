import { readLabel } from './label';
import { cleanLine } from './normalize';
import { singularize } from './singular';
import type { FlagReason } from './types';
import { UNSUPPORTED_MEASURE_WORDS, normalizeUnit, unitKind } from './units';
import { AND_IN_NAME, SIZE_WORDS } from './words';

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
  if (token.toLowerCase() === 'x') return false;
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
  if (parsed.item && itemHasAlternative(parsed.item)) reasons.push('alternative');
  if ((parsed.item && itemHasSeveral(parsed.item)) || readLabel(line)?.list) {
    reasons.push('multi-item');
  }
  const plusAmount = new RegExp(String.raw`\bplus\s+${NUM}|\+\s*${NUM}`, 'i');
  if (plusAmount.test(line) || hasStackedAmounts(line)) reasons.push('compound-amount');
  return reasons;
}

export const needsReview = (parsed: FlagInput): boolean => flagReasons(parsed).length > 0;
