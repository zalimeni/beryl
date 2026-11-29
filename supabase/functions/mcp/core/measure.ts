// GENERATED from packages/core/src/ingredients/measure.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

/** Reading tokens: words, parenthetical groups, sizes, and lengths. */
import { isDecimal, isInteger, readAmount, type Read } from './numbers.ts';
import type { PackageSize } from './ingredient-types.ts';
import { isContainerUnit, normalizeUnit, unitKind } from './units.ts';

export const lower = (token: string | undefined): string => token?.toLowerCase() ?? '';

/** Split into words, keeping a parenthetical group as one token. */
export function tokenize(text: string): string[] {
  return text.match(/\([^)]*\)?|[^\s(]+/g) ?? [];
}

export const isParen = (token: string | undefined): token is string =>
  token?.startsWith('(') === true;

/** The text inside a parenthetical token, without the brackets. */
export const parenText = (token: string): string =>
  token
    .replace(/^\(/, '')
    .replace(/\)$/, '')
    .replace(/^[\s,;:.-]+|[\s,;:-]+$/g, '')
    .trim();

/** A size, and whether the text gave a range ("14 to 16 oz"). A range keeps its low end. */
export interface Measure extends PackageSize {
  range: boolean;
}

const DIMENSION_UNITS: ReadonlySet<string> = new Set(['inch', 'inches', 'cm', 'mm']);

/** Words after a length that make it a cut or a thickness, not an amount of ginger. */
const CUT_WORDS: ReadonlySet<string> = new Set([
  'thick',
  'thin',
  'long',
  'wide',
  'deep',
  'cube',
  'cubes',
  'piece',
  'pieces',
  'slice',
  'slices',
  'strip',
  'strips',
  'round',
  'rounds',
  'chunk',
  'chunks',
]);

/** Read "14 oz", "14-ounce", "14 to 16 oz", "about 200 g", or "15 oz each" as a weight or volume. */
export function parseMeasure(text: string): Measure | null {
  const cleaned = lower(text)
    .replace(/^(?:about|approximately|approx\.?|roughly|around)\s+/, '')
    .replace(/\s+each$/, '')
    .replace(/-\s+to\s+/, ' to ')
    .replace(/(\d)-(?=[a-z])/g, '$1 ');
  const tokens = cleaned.split(' ');
  const amount = readAmount(tokens, 0);
  if (!amount || !/^[\d.]/.test(tokens[0] ?? '')) return null;
  const unit = normalizeUnit(tokens.slice(amount.next).join(' '));
  const kind = unitKind(unit);
  if (!unit || (kind !== 'weight' && kind !== 'volume')) return null;
  return { quantity: amount.value.quantity, unit, range: amount.value.quantityMax !== null };
}

/**
 * Older US recipes write a tablespoon as a capital "T" and a teaspoon as a
 * small "t". Case decides, so these are read before the case-blind table,
 * and only when a word follows ("1 T butter").
 */
const CASE_UNITS: ReadonlyMap<string, string> = new Map([
  ['T', 'tbsp'],
  ['T.', 'tbsp'],
  ['t', 'tsp'],
  ['t.', 'tsp'],
]);

/** Read a unit at `tokens[i]`. Tries a two-word unit ("fl oz") first. */
export function readUnit(tokens: readonly string[], i: number): Read<string> | null {
  const token = tokens[i];
  if (token === undefined || isParen(token)) return null;
  const byCase = CASE_UNITS.get(token);
  if (byCase !== undefined && tokens[i + 1] !== undefined) return { value: byCase, next: i + 1 };
  const two = tokens[i + 1] === undefined ? null : normalizeUnit(`${token} ${tokens[i + 1]}`);
  if (two) return { value: two, next: i + 2 };
  const one = normalizeUnit(token);
  return one ? { value: one, next: i + 1 } : null;
}

/** A size with a hyphen, such as "15-ounce" or "14-oz.". */
export function readHyphenMeasure(tokens: readonly string[], i: number): Read<Measure> | null {
  const token = tokens[i] ?? '';
  if (!/^\d[\d./]*-[a-z.]+$/i.test(token)) return null;
  const value = parseMeasure(token);
  return value ? { value, next: i + 1 } : null;
}

/** A size written as two words, such as "400 g", when a container word follows. */
export function readSpacedMeasure(tokens: readonly string[], i: number): Read<Measure> | null {
  const number = tokens[i] ?? '';
  if (!isInteger(number) && !isDecimal(number)) return null;
  for (const length of [2, 1]) {
    const unitText = tokens.slice(i + 1, i + 1 + length).join(' ');
    const unit = normalizeUnit(unitText);
    const next = i + 1 + length;
    if (unit && isContainerUnit(normalizeUnit(tokens[next]))) {
      const value = parseMeasure(`${number} ${unitText}`);
      if (value) return { value, next };
    }
  }
  return null;
}

/** A size range such as "14 to 16 oz" or "14 - 16 oz", when a container word follows. */
export function readRangeMeasure(tokens: readonly string[], i: number): Read<Measure> | null {
  const amount = readAmount(tokens, i);
  if (!amount || amount.value.quantityMax === null || !/^[\d.]/.test(tokens[i] ?? '')) return null;
  for (const length of [2, 1]) {
    const unitText = tokens.slice(amount.next, amount.next + length).join(' ');
    const next = amount.next + length;
    if (normalizeUnit(unitText) && isContainerUnit(normalizeUnit(tokens[next]))) {
      const value = parseMeasure(`${tokens.slice(i, amount.next).join(' ')} ${unitText}`);
      if (value) return { value, next };
    }
  }
  return null;
}

/** A size at the start of a line that names a container but gives no count: "15 oz can beans". */
export function readContainerSize(tokens: readonly string[], i: number): Read<Measure> | null {
  if (isParen(tokens[i])) {
    // "(14 oz) can tomatoes": the size is in parentheses.
    const measure = parseMeasure(parenText(tokens[i] as string));
    const unit = readUnit(tokens, i + 1);
    return measure && unit && isContainerUnit(unit.value) ? { value: measure, next: i + 1 } : null;
  }
  const size =
    readHyphenMeasure(tokens, i) ?? readSpacedMeasure(tokens, i) ?? readRangeMeasure(tokens, i);
  if (!size) return null;
  const unit = readUnit(tokens, size.next);
  return unit && isContainerUnit(unit.value) ? size : null;
}

/**
 * A length such as "2-inch", "1.5 inch", or "1 - 2 cm". Returns the text for
 * the note. A length in place of an amount means one piece.
 */
export function readDimension(tokens: readonly string[], i: number): Read<string> | null {
  const token = tokens[i] ?? '';
  if (/^\d[\d./]*-(?:inch|inches|cm|mm)$/i.test(token)) return { value: token, next: i + 1 };
  if (!/^[\d.]/.test(token)) return null;
  const amount = readAmount(tokens, i);
  const word = lower(tokens[amount?.next ?? -1]);
  if (!amount || !DIMENSION_UNITS.has(word)) return null;
  const text = `${tokens.slice(i, amount.next).join(' ')} ${word}`.replace(/\s*-\s*/g, '-');
  return { value: text, next: amount.next + 1 };
}

/** True when the word after a length says it is a cut ("1 inch cubes"), not an amount. */
export const isCutWord = (token: string | undefined): boolean => CUT_WORDS.has(lower(token));

/** Split at commas that are not inside parentheses. Each part is trimmed. */
export function splitSegments(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of text) {
    if (char === '(') depth += 1;
    else if (char === ')') depth = Math.max(0, depth - 1);
    if (char === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  parts.push(current.trim());
  return parts;
}
