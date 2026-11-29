import 'server-only';
import {
  focusDay,
  planWeek,
  weekStartsOnFor,
  type FocusDay,
  type PlanWeek,
  type RecipeCourse,
} from '@beryl/core';
import { createClient } from '../supabase/server';
import { byDaySlotTitle } from './order';
import type { PlanSlot } from './options';

/** One planned meal, with its recipe's title. */
export interface PlanEntry {
  readonly id: string;
  readonly plannedOn: string;
  readonly slot: PlanSlot;
  /** Null for a note entry (see `note`). */
  readonly recipeId: string | null;
  /** The recipe's title, or an empty string for a note entry. */
  readonly recipeTitle: string;
  /** Free text for a meal with no recipe, such as Day off. Household text: show as text only. */
  readonly note: string | null;
  /** What the recipe is for, such as main or side. */
  readonly courses: readonly RecipeCourse[];
  /** Null for a main. For a side or dessert, the plan entry of its main. */
  readonly mealId: string | null;
  /** The cooked-log row for this meal, or null when it is not cooked. */
  readonly cookedId: string | null;
  /** How many times the recipe is made: 0.5, 1, 2, 3, or 4. */
  readonly batch: number;
}

/** The household date, from `household_today()`, as the signed-in user. */
export async function loadHouseholdToday(): Promise<string> {
  const supabase = await createClient();
  const today = await supabase.rpc('household_today');
  if (today.error || typeof today.data !== 'string') {
    throw new Error('load household date', { cause: today.error });
  }
  return today.data;
}

/** The plan week, the household date, and the day in focus (#445). */
export type LoadedPlanWeek = PlanWeek & {
  /** The household date, from `household_today()`. */
  readonly today: string;
  /** The day the plan puts first, and what its card is called. */
  readonly focus: FocusDay;
  /** The household IANA time zone, or null for UTC. The client re-checks the focus with it. */
  readonly timeZone: string | null;
};

/**
 * The plan week to show for a requested date, worked out from the household
 * date (`household_today()`) and the planning day. Both reads run as the
 * signed-in user, so row-level security applies.
 *
 * With no valid requested date, the week is the one that holds the focus day
 * (`focusDay`), which is tomorrow after 10pm. The focus is worked out from
 * the current instant and the household time zone in `household_settings`,
 * the same setting that `household_today()` reads. It is computed on every
 * call, and the page is never cached (`force-dynamic`).
 */
export async function loadPlanWeek(requested: unknown, now = new Date()): Promise<LoadedPlanWeek> {
  const supabase = await createClient();
  const [today, settings] = await Promise.all([
    supabase.rpc('household_today'),
    supabase.from('household_settings').select('planning_day, timezone').maybeSingle(),
  ]);
  if (today.error || typeof today.data !== 'string') {
    throw new Error('load household date', { cause: today.error });
  }
  if (settings.error) throw new Error('load planning day', { cause: settings.error });
  const timeZone = settings.data?.timezone ?? null;
  const focus = focusDay(now, timeZone);
  const week = planWeek(requested, focus.focusDate, weekStartsOnFor(settings.data?.planning_day));
  return { ...week, today: today.data, focus, timeZone };
}

type EntryRow = {
  id: string;
  planned_on: string;
  slot: PlanSlot;
  recipe_id: string | null;
  note: string | null;
  meal_id: string | null;
  batch: number | string;
  recipes: { title: string; courses: RecipeCourse[] } | null;
  // One-to-one: a plan entry is cooked at most once.
  cooked_meals: { id: string } | null;
};

function toEntry(row: EntryRow): PlanEntry {
  return {
    id: row.id,
    plannedOn: row.planned_on,
    slot: row.slot,
    recipeId: row.recipe_id,
    recipeTitle: row.recipes?.title ?? '',
    note: row.note,
    courses: row.recipes?.courses ?? [],
    mealId: row.meal_id,
    cookedId: row.cooked_meals?.id ?? null,
    batch: Number(row.batch),
  };
}

const ENTRY_COLUMNS =
  'id, planned_on, slot, recipe_id, note, meal_id, batch, recipes(title, courses), cooked_meals(id)';

/** A plan row that has a recipe. Extras always do. */
export type RecipeEntry = PlanEntry & { readonly recipeId: string };

/** The extras of one meal, by title. */
export async function listExtras(mealId: string): Promise<RecipeEntry[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('plan_entries')
    .select(ENTRY_COLUMNS)
    .eq('meal_id', mealId)
    .overrideTypes<EntryRow[], { merge: false }>();
  if (error) throw new Error('list extras', { cause: error });
  return data
    .map(toEntry)
    .filter((entry): entry is RecipeEntry => entry.recipeId !== null)
    .sort(byDaySlotTitle);
}

/** The plan rows (mains and extras) from `first` to `last`, inclusive, by day, kind, and title. */
export async function listPlanEntries(first: string, last: string): Promise<PlanEntry[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('plan_entries')
    .select(ENTRY_COLUMNS)
    .gte('planned_on', first)
    .lte('planned_on', last)
    .order('planned_on')
    .overrideTypes<EntryRow[], { merge: false }>();
  if (error) throw new Error('list plan entries', { cause: error });
  return data.map(toEntry).sort(byDaySlotTitle);
}

/** One planned meal, or null when it is gone or the caller cannot see it. */
export async function getPlanEntry(id: string): Promise<PlanEntry | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('plan_entries')
    .select(ENTRY_COLUMNS)
    .eq('id', id)
    .maybeSingle()
    .overrideTypes<EntryRow | null, { merge: false }>();
  if (error) throw new Error('get plan entry', { cause: error });
  return data ? toEntry(data) : null;
}
