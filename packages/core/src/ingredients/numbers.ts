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
  half: 0.5,
};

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

/** Read one number at `tokens[i]`: "2", "1/2", "1.5", "1 1/2", or a number word. */
export function readNumber(tokens: readonly string[], i: number): Read<number> | null {
  const token = tokens[i]?.toLowerCase();
  if (token === undefined) return null;
  const word = NUMBER_WORDS[token];
  if (word !== undefined && !isNumeric(token)) {
    const articleFollows =
      token === 'half' && ['a', 'an'].includes(tokens[i + 1]?.toLowerCase() ?? '');
    return { value: word, next: i + (articleFollows ? 2 : 1) };
  }
  const value = parseNumberToken(token);
  if (value === null) return null;
  const following = tokens[i + 1];
  if (isInteger(token) && following !== undefined && FRACTION.test(following)) {
    const fraction = parseNumberToken(following);
    if (fraction !== null) return { value: value + fraction, next: i + 2 };
  }
  return { value, next: i + 1 };
}

export interface Amount {
  quantity: number;
  /** The high end of a range, or null. */
  quantityMax: number | null;
}

/** Read a number or a range such as "2 - 3", "2 to 3", or "1 or 2". */
export function readAmount(tokens: readonly string[], i: number): Read<Amount> | null {
  const first = readNumber(tokens, i);
  if (!first) return null;
  const joiner = tokens[first.next]?.toLowerCase();
  if (joiner === '-' || joiner === 'to' || joiner === 'or') {
    const second = readNumber(tokens, first.next + 1);
    if (second && isNumeric(tokens[first.next + 1] ?? '')) {
      const same = second.value === first.value;
      return {
        value: { quantity: first.value, quantityMax: same ? null : second.value },
        next: second.next,
      };
    }
  }
  return { value: { quantity: first.value, quantityMax: null }, next: first.next };
}
