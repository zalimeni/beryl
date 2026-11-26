/**
 * Batch scaling for ingredient lines. Pure. No unit conversion (#292): a
 * scaled amount keeps its unit. Not vendored: the Edge Functions do not
 * scale lines yet.
 */
import { cleanLine } from './normalize';
import { readAmount } from './numbers';
import { singularize } from './singular';
import { normalizeUnit } from './units';
import { displayUnit } from './units-display';

/** The batch sizes a person can pick. */
export const BATCHES: readonly number[] = [0.5, 1, 2, 3, 4];

export const DEFAULT_BATCH = 1;

/** "½", "1", "2": how a batch reads on its chip. */
export function batchLabel(batch: number): string {
  return batch === 0.5 ? '½' : String(batch);
}

const GLYPHS: ReadonlyArray<readonly [number, string]> = [
  [1 / 8, '⅛'],
  [1 / 4, '¼'],
  [1 / 3, '⅓'],
  [1 / 2, '½'],
  [2 / 3, '⅔'],
  [3 / 4, '¾'],
];

/** Fractions allowed in a scaled amount, nearest first wins. Eighths only below 1. */
const STEPS_SMALL = [0, ...GLYPHS.map(([v]) => v), 1];
const STEPS_LARGE = [0, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 1];

/**
 * Round to a step a cook can measure.
 *   below 1: nearest of ⅛ ¼ ⅓ ½ ⅔ ¾ (never 0)
 *   1 to under 4: nearest of ¼ ⅓ ½ ⅔ ¾ and whole numbers
 *   4 to under 10: nearest half
 *   10 and over: nearest whole number
 */
export function roundAmount(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return value;
  if (value >= 10) return Math.round(value);
  if (value >= 4) return Math.round(value * 2) / 2;
  const whole = Math.floor(value);
  const steps = value < 1 ? STEPS_SMALL : STEPS_LARGE;
  const frac = value - whole;
  let best = steps[0] as number;
  for (const s of steps) if (Math.abs(s - frac) < Math.abs(best - frac) - 1e-9) best = s;
  const result = whole + best;
  return result === 0 ? 1 / 8 : result;
}

/** A rounded amount as readable text: "½", "1½", "400". */
export function formatAmountText(value: number): string {
  const whole = Math.floor(value + 1e-9);
  const frac = value - whole;
  if (frac < 1e-6) return String(whole);
  const glyph = GLYPHS.find(([v]) => Math.abs(v - frac) < 1e-6)?.[1];
  if (glyph) return whole === 0 ? glyph : `${whole}${glyph}`;
  return String(Math.round(value * 100) / 100);
}

/** Scale one amount by `factor` and round it. */
export function scaleAmount(quantity: number, factor: number): number {
  return roundAmount(quantity * factor);
}

/** The factor read as "×2" or "×½". */
export function batchTimes(batch: number): string {
  return `×${batchLabel(batch)}`;
}

/**
 * "Serves 4 · ×2 = 8". At batch 1 it is "Serves 4". Null when the servings
 * are unknown: the chips alone show the batch then.
 */
export function servesText(servings: number | null, batch: number): string | null {
  if (servings === null || servings <= 0) return null;
  if (batch === DEFAULT_BATCH) return `Serves ${servings}`;
  return `Serves ${servings} · ${batchTimes(batch)} = ${formatAmountText(scaleAmount(servings, batch))}`;
}

export interface ScalableLine {
  originalText: string;
  quantity: number | null;
  quantityMax: number | null;
  unit: string | null;
  /** The parsed item, singular. Lets a counted line ("2 eggs") agree with its amount. */
  item?: string | null;
}

function amountText(quantity: number, max: number | null, factor: number): string {
  const low = scaleAmount(quantity, factor);
  if (max === null) return formatAmountText(low);
  const high = scaleAmount(max, factor);
  return low === high
    ? formatAmountText(low)
    : `${formatAmountText(low)}-${formatAmountText(high)}`;
}

/** Match the unit word as written to the scaled quantity, when it is the plain unit. */
function fitUnitWord(word: string, unit: string | null, shown: number): string {
  if (unit === null || normalizeUnit(word) !== unit) return word;
  const plain = word.toLowerCase();
  const plural = displayUnit(unit, 2);
  if (plain !== unit && plain !== plural && plain !== `${unit}s`) return word;
  // A unit with its own display word ("can" reads "tin") keeps the words as written.
  if (displayUnit(unit, 1) !== unit) return word;
  return displayUnit(unit, shown);
}

/** The regular plural of a singular word, or null when the rule is not safe for it. */
function pluralOf(word: string): string | null {
  const plural = /(?:s|x|z|ch|sh)$/.test(word)
    ? `${word}es`
    : /[^aeiou]y$/.test(word)
      ? `${word.slice(0, -1)}ies`
      : `${word}s`;
  return singularize(plural) === word ? plural : null;
}

/** For a counted line, make the item word agree with the scaled amount. */
function fitItemWord(rest: string[], item: string | null | undefined, shown: number): void {
  const last = item?.split(' ').pop();
  if (!last) return;
  for (let i = 0; i < Math.min(rest.length, 4); i += 1) {
    const word = rest[i] as string;
    if (/[,(]/.test(word)) return;
    const bare = word.toLowerCase();
    if (bare === last && shown > 1) rest[i] = pluralOf(last) ?? word;
    else if (bare !== last && singularize(bare) === last && shown <= 1) rest[i] = last;
    else continue;
    return;
  }
}

/**
 * The line's text at `factor`. Only the leading amount changes, so the
 * wording stays as written. A line with no amount is returned as it is. A
 * line whose amount is not at the start (or does not match what was stored)
 * keeps its text and gets " (×2)" so the batch is still visible.
 */
export function scaleLineText(line: ScalableLine, factor: number): string {
  if (factor === DEFAULT_BATCH || line.quantity === null) return line.originalText;
  const tokens = cleanLine(line.originalText).split(' ');
  const read = readAmount(tokens, 0);
  const matches =
    read !== null &&
    Math.abs(read.value.quantity - line.quantity) < 1e-6 &&
    (read.value.quantityMax ?? null) === (line.quantityMax ?? null);
  if (!read || !matches) return `${line.originalText} (${batchTimes(factor)})`;
  const rest = tokens.slice(read.next);
  const shown = line.quantityMax ?? line.quantity;
  const scaled = shown * factor;
  if (line.unit === null) fitItemWord(rest, line.item, scaled);
  else if (rest.length > 0) rest[0] = fitUnitWord(rest[0] as string, line.unit, scaled);
  return [amountText(line.quantity, line.quantityMax, factor), ...rest].join(' ');
}
