/**
 * Finds times in a method step, such as "simmer for 20 minutes", so the recipe
 * page can offer a timer.
 *
 * Rules:
 * - Units: seconds, minutes, hours, in full or short (sec, secs, min, mins,
 *   hr, hrs). A single letter (s, m, h) counts only when it touches the number
 *   ("30s", "15m"), so "5 m" is not read as a time.
 * - Joined times add up: "1 hour 15 minutes", "1 hr and 30 mins", "1h30m".
 * - A range uses its LOWER bound: "bake 25-30 mins" is 25 minutes. A person
 *   checks at the lower time and can restart the timer. The upper bound could
 *   leave the food overdone. The matched text keeps the whole range.
 * - Fractions: "1½ hours", "1 1/2 hours", "1.5 hours", "half an hour", "an
 *   hour", "a minute".
 * - Case does not matter. UK and US spellings are the same words here.
 * - A time over 24 hours or of zero is ignored.
 */

export interface FoundDuration {
  /** Index in the step where the matched text starts. */
  start: number;
  /** Index just after the matched text. */
  end: number;
  /** The timer length in seconds (the lower bound of a range). */
  seconds: number;
  /** The matched text, for example "25-30 minutes". */
  text: string;
}

const MAX_SECONDS = 24 * 3600;

const FRACTIONS: Record<string, number> = {
  '½': 0.5,
  '¼': 0.25,
  '¾': 0.75,
  '⅓': 1 / 3,
  '⅔': 2 / 3,
};

const NUM = String.raw`(?:\d+ \d\/\d|\d+\/\d+|\d+(?:\.\d+)?[½¼¾⅓⅔]?|[½¼¾⅓⅔])`;
const WORD_UNIT = String.raw`[\s-]*(?:seconds?|secs?|minutes?|mins?|hours?|hrs?)`;
const SEGMENT = new RegExp(
  String.raw`(?:(half an hour|an hour|a minute)|(${NUM})(?:\s*(?:[-–—]|to)\s*(${NUM}))?(?:(${WORD_UNIT})|([smh])))(?!\p{L})`,
  'iuy',
);
const COMPOUND_SEP = /\s*(?:,|&|and)?\s*/iy;
const RANGE_SEP = /\s*(?:[-–—]|to)\s*/iy;

function toNumber(raw: string): number {
  const mixed = /^(\d+) (\d)\/(\d)$/.exec(raw);
  if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  const fraction = /^(\d+)\/(\d+)$/.exec(raw);
  if (fraction) return Number(fraction[2]) === 0 ? 0 : Number(fraction[1]) / Number(fraction[2]);
  const last = raw.slice(-1);
  if (last in FRACTIONS) {
    const whole = raw.length > 1 ? Number(raw.slice(0, -1)) : 0;
    return whole + (FRACTIONS[last] ?? 0);
  }
  return Number(raw);
}

/** 0 = seconds, 1 = minutes, 2 = hours. */
function unitRank(unit: string): number {
  const first = unit.replace(/[\s-]/g, '').charAt(0).toLowerCase();
  if (first === 'h') return 2;
  if (first === 'm') return 1;
  return 0;
}

interface Part {
  end: number;
  seconds: number;
  rank: number;
}

function partAt(text: string, index: number): Part | null {
  SEGMENT.lastIndex = index;
  const m = SEGMENT.exec(text);
  if (!m) return null;
  const end = index + m[0].length;
  if (m[1]) {
    const word = m[1].toLowerCase();
    if (word === 'half an hour') return { end, seconds: 1800, rank: 2 };
    return word === 'an hour' ? { end, seconds: 3600, rank: 2 } : { end, seconds: 60, rank: 1 };
  }
  const unit = m[4] ?? m[5] ?? '';
  const rank = unitRank(unit);
  const seconds = toNumber(m[2] ?? '0') * [1, 60, 3600][rank]!;
  return { end, seconds, rank };
}

/** One time, or several joined from large to small ("1 hour 15 minutes"). */
function compoundAt(text: string, index: number): Part | null {
  let part = partAt(text, index);
  if (!part) return null;
  let total = part.seconds;
  let rank = part.rank;
  let end = part.end;
  for (;;) {
    COMPOUND_SEP.lastIndex = end;
    const sep = COMPOUND_SEP.exec(text);
    const next = partAt(text, end + (sep ? sep[0].length : 0));
    if (!next || next.rank >= rank) break;
    part = next;
    total += next.seconds;
    rank = next.rank;
    end = next.end;
  }
  return { end, seconds: total, rank };
}

function startsWord(text: string, index: number): boolean {
  return index === 0 || !/[\p{L}\d./]/u.test(text.charAt(index - 1));
}

/** Every time in the step, left to right. */
export function findDurations(text: string): FoundDuration[] {
  const found: FoundDuration[] = [];
  let i = 0;
  while (i < text.length) {
    const first = startsWord(text, i) ? compoundAt(text, i) : null;
    if (!first) {
      i += 1;
      continue;
    }
    let end = first.end;
    // "1 hour to 1 hour 30 minutes": the lower bound is kept, the rest is part of the range.
    RANGE_SEP.lastIndex = end;
    const sep = RANGE_SEP.exec(text);
    if (sep) {
      const upper = compoundAt(text, end + sep[0].length);
      if (upper) end = upper.end;
    }
    if (first.seconds > 0 && first.seconds <= MAX_SECONDS) {
      found.push({
        start: i,
        end,
        seconds: Math.round(first.seconds),
        text: text.slice(i, end),
      });
    }
    i = end;
  }
  return found;
}

/** A short label for a button: "20 min", "1 h 15 min", "30 sec". */
export function formatDurationLabel(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const parts = [h ? `${h} h` : '', m ? `${m} min` : '', s ? `${s} sec` : ''].filter(Boolean);
  return parts.join(' ') || '0 sec';
}

/** A countdown clock: "19:45", or "1:15:00" from an hour up. */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}
