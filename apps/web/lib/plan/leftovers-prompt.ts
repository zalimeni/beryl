import 'server-only';
import {
  frozenOfferFrom,
  householdSize,
  leftoversAnswered,
  leftoverDays,
  nextFreeDay,
  shouldAskLeftovers,
  weekStartsOnFor,
} from '@beryl/core';
import { createClient } from '../supabase/server';
import { addPlanEntry, describePlanError, type MutationResult } from './mutations';
import { getPlanEntry, listPlanEntries } from './queries';

// The optional "Leftovers?" prompt after Cooked (#372). The rules are pure,
// in `@beryl/core` (`shouldAskLeftovers`, `leftoverDays`, `nextFreeDay`).

/** What the prompt needs: the cooked meal, and the days a leftover can go on. */
export interface LeftoversPrompt {
  readonly entryId: string;
  readonly recipeId: string;
  readonly recipeTitle: string;
  /** The cooked-log row, which "Freeze them" marks. */
  readonly cookedId: string;
  /** The day the meal was planned, so the page can show that week. */
  readonly plannedOn: string;
  /** Days a leftover can be planned on, oldest first. */
  readonly days: readonly string[];
  /** The day to prefill: the next one with nothing planned. */
  readonly defaultDay: string;
}

const ANSWERED = 'The leftovers for that meal are already sorted.';

type Context = {
  prompt: LeftoversPrompt;
  /** Whether the household setting is on and the rule says to ask. */
  ask: boolean;
  /** True when frozen or planned already, so the prompt is not asked again. */
  answered: boolean;
};

/**
 * Read what the prompt needs for one meal. Null when the meal is not a cooked
 * recipe main, so there is nothing to ask about. The reads run as the
 * signed-in user. `ask` says whether the setting and the rule want the prompt.
 */
async function loadContext(entryId: string): Promise<Context | null> {
  const entry = await getPlanEntry(entryId);
  if (entry === null || entry.recipeId === null || entry.cookedId === null) return null;
  if (entry.mealId !== null) return null;

  const supabase = await createClient();
  const [cooked, recipe, settings] = await Promise.all([
    supabase
      .from('cooked_meals')
      .select('cooked_on, leftovers_frozen')
      .eq('id', entry.cookedId)
      .maybeSingle(),
    supabase.from('recipes').select('servings').eq('id', entry.recipeId).maybeSingle(),
    supabase
      .from('household_settings')
      .select('ask_leftovers, adults, children, planning_day')
      .maybeSingle(),
  ]);
  if (cooked.error) throw new Error('load cooked meal', { cause: cooked.error });
  if (recipe.error) throw new Error('load recipe servings', { cause: recipe.error });
  if (settings.error) throw new Error('load leftovers settings', { cause: settings.error });
  if (!cooked.data) return null;

  const days = leftoverDays(cooked.data.cooked_on, weekStartsOnFor(settings.data?.planning_day));
  const planned = await listPlanEntries(days[0]!, days.at(-1)!);
  const busy = new Set(planned.map((row) => row.plannedOn));
  return {
    answered: leftoversAnswered({
      frozen: cooked.data.leftovers_frozen,
      recipeId: entry.recipeId,
      planned,
    }),
    ask: shouldAskLeftovers({
      enabled: settings.data?.ask_leftovers ?? false,
      slot: entry.slot,
      servings: recipe.data?.servings ?? null,
      batch: entry.batch,
      size: householdSize(settings.data?.adults, settings.data?.children),
    }),
    prompt: {
      entryId: entry.id,
      recipeId: entry.recipeId,
      recipeTitle: entry.recipeTitle,
      cookedId: entry.cookedId,
      plannedOn: entry.plannedOn,
      days,
      defaultDay: nextFreeDay(days, busy) ?? days[0]!,
    },
  };
}

/** The prompt for a cooked meal, or null when the household does not want one for it. */
export async function loadLeftoversPrompt(entryId: string): Promise<LeftoversPrompt | null> {
  const context = await loadContext(entryId);
  return context?.ask && !context.answered ? context.prompt : null;
}

/** Plan the same recipe as Leftovers on `on`. The day must be one the prompt offers. */
export async function planLeftovers(entryId: string, on: string): Promise<MutationResult> {
  const context = await loadContext(entryId);
  if (context === null) {
    return { ok: false, message: 'That meal is not cooked, or is no longer on the plan.' };
  }
  if (context.answered) return { ok: false, message: ANSWERED };
  if (!context.prompt.days.includes(on)) {
    return { ok: false, message: 'Choose a day from the list.' };
  }
  return addPlanEntry({ plannedOn: on, slot: 'leftovers', recipeId: context.prompt.recipeId });
}

/** Note that the leftovers of a cooked meal were frozen. Nothing is planned. */
export async function freezeLeftovers(entryId: string): Promise<MutationResult> {
  const context = await loadContext(entryId);
  if (context === null) {
    return { ok: false, message: 'That meal is not cooked, or is no longer on the plan.' };
  }
  if (context.answered) return { ok: false, message: ANSWERED };
  const entry = context.prompt;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('cooked_meals')
    .update({ leftovers_frozen: true })
    .eq('id', entry.cookedId)
    .select('id');
  if (error) return { ok: false, message: describePlanError(error, 'freeze leftovers') };
  if (data.length === 0) return { ok: false, message: 'That meal is no longer cooked.' };
  return { ok: true, plannedOn: entry.plannedOn };
}

/**
 * The recipes whose leftovers were frozen in the last 3 months, newest first,
 * each once, never a retired recipe. The Frozen picker offers them first.
 * Read as the signed-in user.
 */
export async function loadFrozenLeftovers(today: string): Promise<{ id: string; title: string }[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('cooked_meals')
    .select('recipe_id, cooked_on, recipes!inner(title, status)')
    .eq('leftovers_frozen', true)
    .gte('cooked_on', frozenOfferFrom(today))
    .neq('recipes.status', 'retired')
    .order('cooked_on', { ascending: false })
    .overrideTypes<
      { recipe_id: string; cooked_on: string; recipes: { title: string; status: string } }[],
      { merge: false }
    >();
  if (error) throw new Error('load frozen leftovers', { cause: error });
  const seen = new Set<string>();
  return data.flatMap((row) => {
    if (seen.has(row.recipe_id)) return [];
    seen.add(row.recipe_id);
    return [{ id: row.recipe_id, title: row.recipes.title }];
  });
}

/**
 * The prompt to open right after a meal is cooked. The cook is already saved,
 * so a failed read is logged and the prompt skipped: it is never an error for
 * the person. Only the error code is logged.
 */
export async function promptAfterCooked(entryId: string): Promise<LeftoversPrompt | null> {
  try {
    return await loadLeftoversPrompt(entryId);
  } catch (error) {
    const code = (error as { cause?: { code?: string } }).cause?.code;
    console.error('load leftovers prompt failed', { code });
    return null;
  }
}
