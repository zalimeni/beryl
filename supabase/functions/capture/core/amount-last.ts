// GENERATED from packages/core/src/ingredients/amount-last.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

/**
 * Lines that put the amount after the item name: "Butter 1/2 cup",
 * "Onion 2, chopped", "Sugar - 1 tbsp", "Tomatoes, 3 large". The parser
 * moves the amount to the front and reads the line as usual.
 *
 * The pattern is strict. The item is one to five plain words. The amount is
 * a number, then a unit or a size, then at most a preparation word. Anything
 * else is left alone, so a line that ends in a number for another reason
 * ("Serves 4", "Oil for frying 2 inches deep") is not changed.
 */
import { isParen, lower, readUnit, splitSegments, tokenize } from './measure.ts';
import { readAmount } from './numbers.ts';
import { isContainerUnit } from './units.ts';
import { ADVERBS, NOT_AN_ITEM_WORD, PREPARATION_WORDS, SIZE_WORDS } from './words.ts';

const NUMBER_START = /^[\d.]/;
const ITEM_WORD = /^[a-z][a-z'’&/-]*$/i;
/** A plain count with no unit has to be small: "Eggs 3", not "Cabernet 2018". */
const MAX_PLAIN_COUNT = 100;

const ARTICLES: ReadonlySet<string> = new Set(['a', 'an']);

/** A vague amount that ends the line: "Coriander leaves - few", "Salt a little". */
const VAGUE_TAILS: readonly (readonly string[])[] = [
  ['few'],
  ['a', 'few'],
  ['some'],
  ['a', 'little'],
];

function isVagueTail(tokens: readonly string[]): boolean {
  return VAGUE_TAILS.some(
    (words) => words.length === tokens.length && words.every((w, k) => lower(tokens[k]) === w),
  );
}

/** The index where an amount may start: a number, "a" before a unit, or a vague word that ends the line. */
function findAmountStart(tokens: readonly string[]): number {
  return tokens.findIndex((token, index) => {
    if (index === 0 || isParen(token)) return false;
    if (NUMBER_START.test(token)) return true;
    if (ARTICLES.has(lower(token)) && readUnit(tokens, index + 1) !== null) return true;
    return isVagueTail(tokens.slice(index));
  });
}

const isSeparator = (token: string | undefined): boolean => token === '-' || token === ':';

/** The item words, without a closing colon or dash. Null when they do not look like an item. */
function readItemWords(tokens: readonly string[]): string[] | null {
  const words = [...tokens];
  while (isSeparator(words[words.length - 1])) words.pop();
  const last = words[words.length - 1];
  if (last !== undefined && /[:-]$/.test(last) && !last.startsWith('(')) {
    words[words.length - 1] = last.replace(/[:-]+$/, '');
  }
  const plain = words.filter((word) => !isParen(word));
  if (plain.length === 0 || plain.length > 5 || words.length > 7) return null;
  const parensHaveNoDigits = words.every((word) => !isParen(word) || !/\d/.test(word));
  const wordsAreItems = plain.every(
    (word) => ITEM_WORD.test(word) && !NOT_AN_ITEM_WORD.has(lower(word)),
  );
  return parensHaveNoDigits && wordsAreItems ? words : null;
}

const DIMENSION_WORDS: ReadonlySet<string> = new Set(['inch', 'inches', 'cm', 'mm']);

/** Skip "+ 1 tsp" or "plus 2 tbsp" after the first amount. */
function skipSecondAmount(tokens: readonly string[], start: number): number {
  if (!['plus', '+'].includes(lower(tokens[start]))) return start;
  const amount = readAmount(tokens, start + 1);
  const unit = amount ? readUnit(tokens, amount.next) : null;
  return unit ? unit.next : start;
}

/** True when the tokens are an amount, a unit or size, and at most a preparation word. */
function isAmountTail(tokens: readonly string[]): boolean {
  if (isVagueTail(tokens)) return true;
  const article = ARTICLES.has(lower(tokens[0]));
  if (!NUMBER_START.test(tokens[0] ?? '') && !article) return false;
  const amount = readAmount(tokens, 0);
  if (!amount) return false;
  let i = amount.next;
  const skipParens = (): void => {
    while (isParen(tokens[i])) i += 1;
  };
  skipParens();
  const unit = readUnit(tokens, i);
  if (unit) {
    i = unit.next;
    // "28 oz can": a size, then a container.
    const container = readUnit(tokens, i);
    if (container && isContainerUnit(container.value)) i = container.next;
    i = skipSecondAmount(tokens, i);
  } else if (DIMENSION_WORDS.has(lower(tokens[i]))) {
    i += 1;
  }
  skipParens();
  while (SIZE_WORDS.has(lower(tokens[i])) || lower(tokens[i]) === 'each' || isParen(tokens[i])) {
    i += 1;
  }
  while (
    i < tokens.length &&
    (PREPARATION_WORDS.has(lower(tokens[i])) ||
      ADVERBS.has(lower(tokens[i])) ||
      lower(tokens[i]) === 'and')
  ) {
    i += 1;
  }
  if (i !== tokens.length) return false;
  if (unit !== null) return true;
  if (article) return false; // "a pinch" is an amount. "a" alone is not.
  // "80/20" is a ratio, not an amount: a plain fraction has to be below one.
  if (/^\d+\/\d+$/.test(tokens[0] ?? '') && amount.value.quantity >= 1) return false;
  return (amount.value.quantityMax ?? amount.value.quantity) < MAX_PLAIN_COUNT;
}

/** Join the moved amount, the item words, and the rest of the line. */
function rebuild(amount: string[], item: string[], rest: string[]): string {
  return [`${amount.join(' ')} ${item.join(' ')}`, ...rest].join(', ');
}

/**
 * Move an amount that follows the item to the front of the line. Returns
 * the text unchanged when the line does not clearly match.
 */
export function moveAmountFirst(text: string): string {
  const segments = splitSegments(text);
  const first = tokenize(segments[0] ?? '');
  if (first.length === 0 || readAmount(first, 0) !== null) return text;

  // "Butter 1/2 cup" and "Onion 2, chopped": the amount ends the first part.
  const at = findAmountStart(first);
  if (at > 0) {
    const item = readItemWords(first.slice(0, at));
    const amount = first.slice(at);
    return item && isAmountTail(amount) ? rebuild(amount, item, segments.slice(1)) : text;
  }

  // "Tomatoes, 3 large": the amount is the second part.
  const second = tokenize(segments[1] ?? '');
  const item = readItemWords(first);
  if (item && second.length > 0 && isAmountTail(second)) {
    return rebuild(second, item, segments.slice(2));
  }
  return text;
}
