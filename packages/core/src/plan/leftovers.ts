// The optional "Leftovers?" prompt after Cooked (#372). Pure.
//
// Nothing here is a household choice. Whether to ask, and how many people
// the household feeds, are data the caller reads from the database.

import { addDays, startOfWeek } from './week';

/** The kind of a plan entry, as stored. Only a weeknight meal asks. */
export type AskSlot = 'weeknight_meal' | 'prep_session' | 'leftovers' | 'frozen';

/**
 * How many people the household feeds: adults plus children. Null when
 * neither is set, or both are 0, so no size is known.
 */
export function householdSize(
  adults: number | null | undefined,
  children: number | null | undefined,
): number | null {
  if (adults == null && children == null) return null;
  const total = (adults ?? 0) + (children ?? 0);
  return total > 0 ? total : null;
}

export interface AskInput {
  /** The household setting "Ask about leftovers after Cooked". */
  readonly enabled: boolean;
  readonly slot: AskSlot;
  /** What the recipe makes, or null when unknown. */
  readonly servings: number | null;
  /** How many times the recipe is made: 0.5, 1, 2, 3, or 4. */
  readonly batch: number;
  /** From `householdSize`, or null when not set. */
  readonly size: number | null;
}

/**
 * Whether to ask "Leftovers?" after a meal is marked cooked. Only when the
 * setting is on and the meal is a weeknight meal. With a household size, only
 * when the meal makes more servings than people (servings times the batch).
 * Unknown servings, or no size, ask.
 */
export function shouldAskLeftovers(input: AskInput): boolean {
  if (!input.enabled || input.slot !== 'weeknight_meal') return false;
  if (input.size === null || input.servings === null) return true;
  return input.servings * input.batch > input.size;
}

/**
 * The days a leftover can be planned on: every day after `cookedOn` to the end
 * of the next plan week. Oldest first.
 */
export function leftoverDays(cookedOn: string, weekStartsOn: number): string[] {
  const last = addDays(startOfWeek(cookedOn, weekStartsOn), 13);
  const days: string[] = [];
  for (let day = addDays(cookedOn, 1); day <= last; day = addDays(day, 1)) days.push(day);
  return days;
}

/**
 * The day to prefill for the leftovers: the first of `days` that has no
 * planned meal at all. When every day has one, the first day, so there is
 * always an answer. Null only when `days` is empty.
 */
export function nextFreeDay(days: readonly string[], busy: ReadonlySet<string>): string | null {
  return days.find((day) => !busy.has(day)) ?? days[0] ?? null;
}

/** How long a recipe is offered first in the Frozen picker after "Freeze them". */
export const FROZEN_OFFER_MONTHS = 3;

/** The first cooked date whose frozen leftovers are still offered on `today`. */
export function frozenOfferFrom(today: string): string {
  const [year, month, day] = today.split('-').map(Number) as [number, number, number];
  const index = year * 12 + (month - 1) - FROZEN_OFFER_MONTHS;
  const y = Math.floor(index / 12);
  const m = (index % 12) + 1;
  // Clamp to the month's length (31 May less 3 months is 28 or 29 Feb).
  const length = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(Math.min(day, length)).padStart(2, '0')}`;
}

/**
 * Whether the "Leftovers?" prompt was already answered for a cooked meal: its
 * leftovers were frozen, or a Leftovers entry for the same recipe is already
 * planned in the offered days. `planned` holds the plan rows of those days.
 */
export function leftoversAnswered(input: {
  readonly frozen: boolean;
  readonly recipeId: string;
  readonly planned: readonly { readonly recipeId: string | null; readonly slot: string }[];
}): boolean {
  return (
    input.frozen ||
    input.planned.some((row) => row.slot === 'leftovers' && row.recipeId === input.recipeId)
  );
}
