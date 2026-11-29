// Stock levels and the weekly stock check (#376, #436). Pure.
//
// An answer is a level: plenty, some, low ("Running low"), or out. The review
// asks "Have it" (saves some) or "Need it" (saves out) about pantry items, and
// about any item with an answer. An answer is kept for a number of days (the
// household setting stock_check_days). Within that time the review
// pre-selects it and says when it was given. After that it asks again with
// nothing selected.
//
// Between answers the level is estimated: each cook of a recipe that uses the
// item is one "use", and an item drops one level every few uses (3 by
// default, 2 if it is used fast, 5 if it lasts). An answer resets the
// estimate. When the estimate reaches low, the review pre-ticks the item.
//
// Days are calendar days in the household's time zone, so an answer given
// at 23:50 is one day old at 00:10. With an interval of N, an answer given
// on day D is kept through day D + N - 1 and asked again on day D + N.

import { localDate } from '../preferences/local-date';
import { getUnit, unitKind } from '../ingredients/units';

export const STOCK_LEVELS = ['plenty', 'some', 'low', 'out'] as const;
export type StockLevel = (typeof STOCK_LEVELS)[number];
export const STOCK_LASTS = ['fast', 'normal', 'slow'] as const;
export type StockLasts = (typeof STOCK_LASTS)[number];
export const STOCK_MODES = ['smart', 'always', 'never'] as const;
export type StockMode = (typeof STOCK_MODES)[number];

export const STOCK_LEVEL_LABELS: Record<StockLevel, string> = {
  plenty: 'Plenty',
  some: 'Some',
  low: 'Running low',
  out: 'Out, buy now',
};
export const STOCK_LASTS_LABELS: Record<StockLasts, string> = {
  fast: 'Fast',
  normal: 'Normal',
  slow: 'Slow',
};
export const STOCK_MODE_LABELS: Record<StockMode, string> = {
  smart: 'Smart',
  always: 'Always ask',
  never: 'Never ask',
};

/** How many uses take an item down one level. */
export const USES_PER_LEVEL: Record<StockLasts, number> = { fast: 2, normal: 3, slow: 5 };

/** An answer older than this many days is ignored by the estimate. */
export const STOCK_ESTIMATE_DAYS = 90;

export const isStockLevel = (v: unknown): v is StockLevel =>
  typeof v === 'string' && (STOCK_LEVELS as readonly string[]).includes(v);
export const isStockLasts = (v: unknown): v is StockLasts =>
  typeof v === 'string' && (STOCK_LASTS as readonly string[]).includes(v);
export const isStockMode = (v: unknown): v is StockMode =>
  typeof v === 'string' && (STOCK_MODES as readonly string[]).includes(v);

/** What the simple Have it / Need it choice saves. */
export const HAVE_IT_LEVEL: StockLevel = 'some';
export const NEED_IT_LEVEL: StockLevel = 'out';

/** Salt, water, and ice never get a stock question and never burn down. */
const EXEMPT = new Set([
  'salt',
  'sea salt',
  'kosher salt',
  'table salt',
  'flaky salt',
  'water',
  'cold water',
  'hot water',
  'warm water',
  'boiling water',
  'ice',
  'ice cubes',
]);

export function isStockExempt(name: string | null | undefined): boolean {
  return name ? EXEMPT.has(name.trim().toLowerCase().replace(/\s+/g, ' ')) : false;
}

/** The household setting's default, as in the migration. */
export const DEFAULT_STOCK_CHECK_DAYS = 7;
export const STOCK_CHECK_DAYS_MIN = 1;
export const STOCK_CHECK_DAYS_MAX = 90;

/** The newest stock answer for an ingredient. */
export interface StockCheck {
  level: StockLevel;
  /** When it was given: a Date, or the ISO timestamp the database returns. */
  checkedAt: Date | string;
}

export type StockState =
  /** Never answered, or the answer is old enough to ask again. Nothing is selected. */
  | { status: 'ask' }
  /** Answered within the interval. Pre-select it and say how long ago. */
  | { status: 'answered'; level: StockLevel; daysAgo: number };

/** A whole number from 1 to 90, else the default. Guards a bad setting. */
export function stockCheckInterval(days: number | null | undefined): number {
  return typeof days === 'number' &&
    Number.isInteger(days) &&
    days >= STOCK_CHECK_DAYS_MIN &&
    days <= STOCK_CHECK_DAYS_MAX
    ? days
    : DEFAULT_STOCK_CHECK_DAYS;
}

/** Whole calendar days from one `YYYY-MM-DD` date to another. */
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/**
 * Whether to ask again. `check` is the newest answer or null. A bad
 * timestamp counts as no answer. A time in the future (a clock that ran
 * ahead) counts as today.
 */
export function stockState(
  check: StockCheck | null | undefined,
  now: Date,
  intervalDays: number | null | undefined,
  timeZone: string | null | undefined,
): StockState {
  if (!check) return { status: 'ask' };
  const at = check.checkedAt instanceof Date ? check.checkedAt : new Date(check.checkedAt);
  if (Number.isNaN(at.getTime())) return { status: 'ask' };
  const daysAgo = Math.max(0, daysBetween(localDate(at, timeZone), localDate(now, timeZone)));
  if (daysAgo >= stockCheckInterval(intervalDays)) return { status: 'ask' };
  return { status: 'answered', level: check.level, daysAgo };
}

/** "checked today", "checked yesterday", or "checked 3 days ago". */
export function checkedAgo(daysAgo: number): string {
  if (daysAgo <= 0) return 'checked today';
  if (daysAgo === 1) return 'checked yesterday';
  return `checked ${daysAgo} days ago`;
}

/** The recipe line facts that a use is worked out from. */
export interface UseLine {
  quantity: number | null;
  quantityMax?: number | null;
  /** The canonical unit key, or null. */
  unit: string | null;
  /** The catalog kind of the ingredient. */
  buyAs: 'pantry' | 'whole' | 'measured' | null;
}

const ML: Record<string, number> = {
  ml: 1,
  cl: 10,
  dl: 100,
  l: 1000,
  cup: 240,
  'fl oz': 30,
  pint: 473,
  quart: 946,
  gallon: 3785,
};
const GRAMS: Record<string, number> = { g: 1, mg: 0.001, kg: 1000, oz: 28, lb: 454 };
const TSP: Record<string, number> = { tsp: 1, dsp: 2, tbsp: 3 };

/**
 * How many uses one cook of a recipe takes from an item, at the batch (the
 * recipe's multiplier: 0.5, 1, 2, 3, 4). The amount is read at the recipe's
 * own size, then multiplied by the batch.
 *
 * - Salt, water, and ice: 0.
 * - A pantry item in spoons: up to 1 tsp is half a use, up to 2 tbsp is one,
 *   more is two.
 * - Cans, jars, and other containers: each is one whole level, so it counts
 *   as a level's worth of uses (3, or 2 or 5 for a fast or slow item).
 * - Weight and volume: 250 g, 250 ml, or 1 cup and over is two uses.
 * - Anything else, or no amount: one use.
 */
export function uses(
  line: UseLine,
  batch: number,
  lasts: StockLasts = 'normal',
  name?: string | null,
): number {
  if (isStockExempt(name)) return 0;
  const b = Number.isFinite(batch) && batch > 0 ? batch : 1;
  const q = line.quantity ?? line.quantityMax ?? null;
  if (q === null || !(q > 0) || !line.unit) return b;
  const unit = line.unit;
  if (getUnit(unit)?.container) return q * USES_PER_LEVEL[lasts] * b;
  if (line.buyAs === 'pantry' && unit in TSP) {
    const tsp = q * (TSP[unit] as number);
    return (tsp <= 1 ? 0.5 : tsp <= 6 ? 1 : 2) * b;
  }
  const kind = unitKind(unit);
  if (kind === 'weight' && unit in GRAMS) return (q * (GRAMS[unit] as number) >= 250 ? 2 : 1) * b;
  if (kind === 'volume' && unit in ML) {
    return (unit === 'cup' ? q >= 1 : q * (ML[unit] as number) >= 250) ? 2 * b : b;
  }
  if (kind === 'volume' && unit in TSP) return (q * (TSP[unit] as number) * 5 >= 250 ? 2 : 1) * b;
  return b;
}

const rank = (l: StockLevel): number => STOCK_LEVELS.indexOf(l);

/**
 * The estimated level now: the last answer, lowered one level for every
 * `USES_PER_LEVEL[lasts]` uses since. `cooksSince` holds the uses of each cook
 * since the answer. Never goes below out.
 */
export function estimate(
  lastAnswer: StockLevel,
  cooksSince: readonly number[],
  lasts: StockLasts = 'normal',
): StockLevel {
  const total = cooksSince.reduce((sum, u) => sum + (u > 0 ? u : 0), 0);
  const steps = Math.floor(total / USES_PER_LEVEL[lasts] + 1e-9);
  return STOCK_LEVELS[Math.min(rank(lastAnswer) + steps, STOCK_LEVELS.length - 1)] as StockLevel;
}

/** Whether a level pre-ticks "Need it": smart mode, and low or out. */
export function shouldPreTick(level: StockLevel | null, mode: StockMode): boolean {
  return mode === 'smart' && (level === 'low' || level === 'out');
}

/** Everything the rules read for the items of one review. */
export interface StockInputs {
  mode: StockMode;
  intervalDays: number | null | undefined;
  timeZone: string | null | undefined;
  /** The newest answer for each catalog ingredient that has one. */
  checks: Readonly<Record<string, StockCheck | undefined>>;
  /** The "lasts" of each catalog ingredient. Absent means normal. */
  lasts: Readonly<Record<string, StockLasts | undefined>>;
  /** The uses of each cook since the newest answer, for each ingredient. */
  uses: Readonly<Record<string, readonly number[] | undefined>>;
}

export interface StockView {
  /** Show the Have it / Need it question. */
  asks: boolean;
  /** The estimated level, or null when there is nothing to estimate from. */
  level: StockLevel | null;
  /** The level was lowered by cooking since the answer. */
  probablyLow: boolean;
  /** The kept answer, for the "checked 3 days ago" note. */
  state: StockState;
  /** Which of Have it / Need it is selected: null for none. */
  selected: 'have' | 'need' | null;
  /** The tick to start with, or undefined for the group's own default. */
  tick: boolean | undefined;
}

const NOTHING: StockView = {
  asks: false,
  level: null,
  probablyLow: false,
  state: { status: 'ask' },
  selected: null,
  tick: undefined,
};

/**
 * What the review shows for one group with a catalog ingredient. `never` and
 * the exempt list ask nothing. `always` asks every time with nothing
 * selected. `smart` keeps a recent answer, lowers it by the cooks since, and
 * ticks "Need it" when the estimate is low or out.
 */
export function stockView(
  group: { name: string; buyAs: 'pantry' | 'whole' | 'measured' | null },
  ingredientId: string,
  inputs: StockInputs,
  now: Date,
): StockView {
  const check = inputs.checks[ingredientId];
  if (inputs.mode === 'never' || isStockExempt(group.name) || !asksStock(group.buyAs, check)) {
    return NOTHING;
  }
  if (inputs.mode === 'always') return { ...NOTHING, asks: true };
  const state = stockState(check, now, inputs.intervalDays, inputs.timeZone);
  if (!check) return { ...NOTHING, asks: true, state };
  const level = estimate(
    check.level,
    inputs.uses[ingredientId] ?? [],
    inputs.lasts[ingredientId] ?? 'normal',
  );
  const probablyLow = rank(level) > rank(check.level) && (level === 'low' || level === 'out');
  const low = level === 'low' || level === 'out';
  let tick: boolean | undefined;
  if (probablyLow || (state.status === 'answered' && shouldPreTick(level, inputs.mode)))
    tick = true;
  else if (state.status === 'answered') tick = false;
  const selected = state.status === 'answered' && !probablyLow ? (low ? 'need' : 'have') : null;
  return { asks: true, level, probablyLow, state, selected, tick };
}

/**
 * Whether a review group shows the Have it / Need it pair: every pantry
 * item, and any other item that has an answer. Never salt, water, or ice.
 */
export function asksStock(
  buyAs: 'pantry' | 'whole' | 'measured' | null,
  check: StockCheck | null | undefined,
  name?: string | null,
): boolean {
  return !isStockExempt(name) && (buyAs === 'pantry' || (check !== null && check !== undefined));
}
