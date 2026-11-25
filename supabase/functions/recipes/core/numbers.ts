// GENERATED from packages/core/src/ingredients/numbers.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

/** Reading amounts: numbers, fractions, number words, and ranges. */

const NUMBER_WORDS: Readonly<Record<string, number>> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  eighteen: 18,
  twenty: 20,
  half: 0.5,
  quarter: 0.25,
};

/** Fraction names, singular and plural, as the part of a whole. */
const FRACTION_WORDS: Readonly<Record<string, number>> = {
  half: 1 / 2,
  halves: 1 / 2,
  third: 1 / 3,
  thirds: 1 / 3,
  quarter: 1 / 4,
  quarters: 1 / 4,
  fourth: 1 / 4,
  fourths: 1 / 4,
  fifth: 1 / 5,
  fifths: 1 / 5,
  eighth: 1 / 8,
  eighths: 1 / 8,
};

/** "one-half", "two-thirds", "three-quarters": a number word, a hyphen, a fraction word. */
const WORD_FRACTION =
  /^(a|an|one|two|three|four|five)[- ](half|halves|thirds?|quarters?|fourths?|fifths?|eighths?)$/;

const INT = /^\d+$/;
const FRACTION = /^\d+\/\d+$/;
const DECIMAL = /^\d*\.\d+$/;

export const isInteger = (token: string): boolean => INT.test(token);
export const isDecimal = (token: string): boolean => DECIMAL.test(token);
export const isNumeric = (token: string): boolean =>
  INT.test(token) || FRACTION.test(token) || DECIMAL.test(token);

/** A plain number token ("2", "1.5", ".5", "3/4") as a number, or null. */
export function parseNumberToken(token: string): number | null {
  if (FRACTION.test(token)) {
    const [top, bottom] = token.split('/').map(Number) as [number, number];
    return bottom === 0 ? null : top / bottom;
  }
  return isNumeric(token) ? Number(token) : null;
}

export interface Read<T> {
  value: T;
  /** The index of the first token after what was read. */
  next: number;
}

/** Skip "of" and an article after a fraction word: "half of an onion", "a quarter of a cup". */
function afterFractionWord(tokens: readonly string[], start: number): number {
  let i = start;
  if (tokens[i]?.toLowerCase() === 'of') i += 1;
  if (['a', 'an', 'the'].includes(tokens[i]?.toLowerCase() ?? '')) i += 1;
  return i;
}

/** "a half", "a quarter", "an eighth": an article and a fraction word. */
function readArticleFraction(tokens: readonly string[], i: number): Read<number> | null {
  const word = FRACTION_WORDS[tokens[i + 1]?.toLowerCase() ?? ''];
  return word === undefined ? null : { value: word, next: i + 2 };
}

/** "and a half" or "and a quarter" after a whole number: "one and a half". */
function readAndFraction(tokens: readonly string[], i: number): Read<number> | null {
  if (tokens[i]?.toLowerCase() !== 'and') return null;
  const start = ['a', 'an'].includes(tokens[i + 1]?.toLowerCase() ?? '') ? i + 1 : i;
  const word = FRACTION_WORDS[tokens[start + 1]?.toLowerCase() ?? ''];
  return word === undefined ? null : { value: word, next: start + 2 };
}

/** Read one number at `tokens[i]`: "2", "1/2", "1.5", "1 1/2", or a number word. */
export function readNumber(tokens: readonly string[], i: number): Read<number> | null {
  const token = tokens[i]?.toLowerCase();
  if (token === undefined) return null;
  const hyphenated = WORD_FRACTION.exec(token);
  if (hyphenated) {
    const whole = NUMBER_WORDS[hyphenated[1] as string] as number;
    return { value: whole * (FRACTION_WORDS[hyphenated[2] as string] as number), next: i + 1 };
  }
  if (token === 'a' || token === 'an') {
    const fraction = readArticleFraction(tokens, i);
    if (fraction) return { value: fraction.value, next: afterFractionWord(tokens, fraction.next) };
  }
  const word = NUMBER_WORDS[token];
  if (word !== undefined && !isNumeric(token)) {
    if (token === 'half' || token === 'quarter') {
      return { value: word, next: afterFractionWord(tokens, i + 1) };
    }
    const extra = readAndFraction(tokens, i + 1);
    if (extra) return { value: word + extra.value, next: extra.next };
    return { value: word, next: i + 1 };
  }
  const value = parseNumberToken(token);
  if (value === null) return null;
  const following = tokens[i + 1];
  if (isInteger(token) && following !== undefined && FRACTION.test(following)) {
    const fraction = parseNumberToken(following);
    if (fraction !== null) return { value: value + fraction, next: i + 2 };
  }
  const extra = isInteger(token) ? readAndFraction(tokens, i + 1) : null;
  if (extra) return { value: value + extra.value, next: extra.next };
  return { value, next: i + 1 };
}

export interface Amount {
  quantity: number;
  /** The high end of a range, or null. */
  quantityMax: number | null;
}

/** A token that can end a range: a number, or a number word other than an article or a fraction. */
function isRangeEnd(token: string): boolean {
  const word = token.toLowerCase();
  return (
    isNumeric(token) || (word in NUMBER_WORDS && !['a', 'an', 'half', 'quarter'].includes(word))
  );
}

/** Read a number or a range such as "2 - 3", "2 to 3", or "1 or 2". */
export function readAmount(tokens: readonly string[], i: number): Read<Amount> | null {
  const first = readNumber(tokens, i);
  if (!first) return null;
  const joiner = tokens[first.next]?.toLowerCase();
  if (joiner === '-' || joiner === 'to' || joiner === 'or') {
    const second = readNumber(tokens, first.next + 1);
    if (second && isRangeEnd(tokens[first.next + 1] ?? '')) {
      const same = second.value === first.value;
      return {
        value: { quantity: first.value, quantityMax: same ? null : second.value },
        next: second.next,
      };
    }
  }
  return { value: { quantity: first.value, quantityMax: null }, next: first.next };
}
