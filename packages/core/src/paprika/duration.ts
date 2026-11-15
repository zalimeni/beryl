// Times in a Paprika recipe are free text that a person typed: "15 min",
// "1 hr 20 mins", "1 hour", "PT20M", or just "20". This reader accepts the
// forms people really write and rejects the rest. Pure.

import { MAX_MINUTES, parseIsoDuration } from '../recipe-import/duration';
import { htmlToText } from '../recipe-import/html-text';

/** Longer text is not a time. It also keeps the pattern work small. */
const MAX_TEXT = 100;

const VULGAR_FRACTIONS: Readonly<Record<string, number>> = {
  '½': 0.5,
  '¼': 0.25,
  '¾': 0.75,
  '⅓': 1 / 3,
  '⅔': 2 / 3,
  '⅛': 0.125,
};

// A number: "1 1/2", "1/2", "1.5", "1,5", or "20".
const NUMBER = String.raw`(\d{1,6}\s+\d{1,3}/\d{1,3}|\d{1,6}/\d{1,3}|\d{1,6}(?:[.,]\d{1,6})?)`;
// One part of a time: a number or a range, then a unit. The unit must not run on into a longer word.
const PART = new RegExp(
  String.raw`^\s*${NUMBER}(?:\s*(?:-|–|to)\s*${NUMBER})?\s*(days?|d|hours?|hrs?|hr|h|minutes?|mins?|min|m)(?![a-z])\.?`,
);

const UNIT_RANK: Readonly<Record<string, number>> = { d: 3, h: 2, m: 1 };
const UNIT_MINUTES: Readonly<Record<string, number>> = { d: 1440, h: 60, m: 1 };

function numberOf(text: string): number | null {
  const mixed = /^(\d+)\s+(\d+)\/(\d+)$/.exec(text);
  if (mixed) {
    const denominator = Number(mixed[3]);
    return denominator === 0 ? null : Number(mixed[1]) + Number(mixed[2]) / denominator;
  }
  const fraction = /^(\d+)\/(\d+)$/.exec(text);
  if (fraction) {
    const denominator = Number(fraction[2]);
    return denominator === 0 ? null : Number(fraction[1]) / denominator;
  }
  const value = Number(text.replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

/** Turn "1½" into "1.5" and "½" into "0.5", so the number pattern can read them. */
function expandFractions(text: string): string {
  return text.replace(/(\d+)?\s*([½¼¾⅓⅔⅛])/g, (_, whole, mark) => {
    const value = Number(whole ?? 0) + (VULGAR_FRACTIONS[mark as string] ?? 0);
    return ` ${value} `;
  });
}

/**
 * Read a Paprika time as whole minutes.
 *
 * It reads:
 * - minutes and hours, alone or together: "15 min", "1 hr", "1 hour 20 mins", "1h20m", "2 days"
 * - decimals and fractions: "1.5 hours", "1 1/2 hours", "1½ hours"
 * - a range, which takes the larger end: "30-40 minutes"
 * - "an hour"
 * - a leading "about", "approx.", "around", or "~"
 * - an ISO 8601 duration: "PT20M", "PT1H30M"
 * - a plain number, or a number as text, which means minutes: 20, "20"
 *
 * It returns null for anything else: empty or non-text values, negative
 * numbers, units in the wrong order ("20 min 1 hr"), words such as
 * "overnight", extra words, and anything over 7 days. A time of zero is
 * returned as 0. The caller decides that zero means "no time".
 */
export function parseLooseDuration(value: unknown): number | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) return null;
    const rounded = Math.round(value);
    return rounded > MAX_MINUTES ? null : rounded;
  }
  if (typeof value !== 'string' || value.length > MAX_TEXT * 4) return null;

  let text = htmlToText(value).toLowerCase();
  if (text === '' || text.length > MAX_TEXT) return null;

  if (text.startsWith('p')) return parseIsoDuration(text);

  text = expandFractions(text)
    .replace(/^(?:about|approximately|approx\.?|around|roughly|~)\s*/, '')
    .replace(/\ban?\s+(?=hour|hr|day|min)/g, '1 ')
    .replace(/\s*(?:(?<!\d),|,(?!\d)|&|\+|\band\b)\s*/g, ' ')
    .trim();
  if (text === '') return null;

  // A plain number is minutes.
  if (/^\d{1,6}(?:[.,]\d{1,6})?$/.test(text))
    return parseLooseDuration(Number(text.replace(',', '.')));

  let total = 0;
  let lastRank = Number.POSITIVE_INFINITY;
  let rest = text;
  while (rest.trim() !== '') {
    const match = PART.exec(rest);
    if (!match) return null;
    const low = numberOf(match[1] ?? '');
    const high = match[2] === undefined ? low : numberOf(match[2]);
    const unit = (match[3] ?? '').charAt(0);
    const rank = UNIT_RANK[unit];
    const size = UNIT_MINUTES[unit];
    if (low === null || high === null || rank === undefined || size === undefined) return null;
    // Largest unit first, each unit once: "1 hr 20 min", never "20 min 1 hr".
    if (rank >= lastRank) return null;
    lastRank = rank;
    total += Math.max(low, high) * size;
    rest = rest.slice(match[0].length);
  }
  const minutes = Math.round(total);
  return minutes > MAX_MINUTES ? null : minutes;
}
