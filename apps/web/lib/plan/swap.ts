import 'server-only';
import { addDays, BATCHES, swapBatch } from '@beryl/core';
import { createClient } from '../supabase/server';
import type { SwapInput } from './input';
import { leftoversOf } from './swap-leftovers';
import { canHaveBatch } from './meals';
import { describePlanError, type MutationResult } from './mutations';
import { getPlanEntry, listPlanEntries, loadPlanWeek, type PlanEntry } from './queries';

// Swapping a meal (#448). Leftovers have no stored link to the meal they come
// from, so the ones that depend on a swapped meal are found by the rule the
// week card uses (`leftoversSource`): see `leftoversOf`.

/** A refused swap that should send the person back to the step (#448). */
export type SwapResult =
  | MutationResult
  | {
      readonly ok: false;
      readonly message: string;
      /** Set when the leftovers are not what the person saw: show the step again. */
      readonly review: { readonly plannedOn: string };
    };

const CHANGED = 'The leftovers have changed. Look again, then swap.';
const GONE = 'That meal is no longer on the plan. Reload the page to see the latest.';

/** A Leftovers entry that depends on the swapped meal. */
export interface DependentLeftovers {
  readonly id: string;
  readonly plannedOn: string;
}

/**
 * The Leftovers entries that depend on `entry`. The window runs from the
 * start of its plan week to the end of the next plan week, which is as far as
 * "Plan them" (#372) offers a day.
 */
export async function loadDependentLeftovers(entry: PlanEntry): Promise<DependentLeftovers[]> {
  if (entry.recipeId === null || entry.slot === 'leftovers') return [];
  const week = await loadPlanWeek(entry.plannedOn);
  const rows = await listPlanEntries(week.days[0]!, addDays(week.days[week.days.length - 1]!, 7));
  // Leftovers are never cooked, so a cooked one is not touched (defence).
  const cooked = new Set(rows.filter((row) => row.cookedId !== null).map((row) => row.id));
  return leftoversOf(entry, rows)
    .filter((row) => !cooked.has(row.id))
    .map(({ id, plannedOn }) => ({ id, plannedOn }));
}

/** What the swap step shows for one meal and its new recipe. */
export interface SwapStep {
  readonly entry: PlanEntry;
  readonly newTitle: string;
  readonly dependents: readonly DependentLeftovers[];
  /** True when the meal has a batch to change. */
  readonly hasBatch: boolean;
  /** The batch to start from: the best guess from servings, or the old batch. */
  readonly batch: number;
}

async function loadServings(
  ids: readonly string[],
): Promise<Map<string, { title: string; servings: number | null }>> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('recipes')
    .select('id, title, servings')
    .in('id', [...ids]);
  if (error) throw new Error('load recipe servings', { cause: error });
  return new Map(data.map((row) => [row.id, { title: row.title, servings: row.servings }]));
}

/** Read what the swap needs. Null when the meal or the new recipe is gone, or the meal is a note. */
export async function loadSwapStep(entryId: string, recipeId: string): Promise<SwapStep | null> {
  const entry = await getPlanEntry(entryId);
  if (entry === null || entry.recipeId === null) return null;
  const [recipes, dependents] = await Promise.all([
    loadServings([entry.recipeId, recipeId]),
    loadDependentLeftovers(entry),
  ]);
  const next = recipes.get(recipeId);
  if (!next) return null;
  const hasBatch = canHaveBatch(entry);
  const batch = hasBatch
    ? swapBatch({
        batch: entry.batch,
        oldServings: recipes.get(entry.recipeId)?.servings,
        newServings: next.servings,
      })
    : entry.batch;
  return { entry, newTitle: next.title, dependents, hasBatch, batch };
}

/**
 * Swap the recipe of one planned meal (#448).
 *
 * - The new recipe gets the batch from `swapBatch`, or the one the person
 *   chose in the step. Its sides and dessert follow the batch.
 * - Leftovers that depend on the meal (`loadDependentLeftovers`): the step
 *   must have been shown (`leftoversStep`). Keep follows the new recipe, and
 *   not keeping removes them.
 *
 * The client cannot run these writes in one transaction and a migration is
 * out of scope, so the meal is changed first and the rest follows. If a later
 * write fails, the meal is put back, so the person sees one clear error and
 * the plan is as it was. If even that fails, the message says so.
 */
export async function swapPlanEntry(input: SwapInput): Promise<SwapResult> {
  const step = await loadSwapStep(input.entryId, input.recipeId);
  if (step === null) return { ok: false, message: GONE };
  const { entry, dependents } = step;
  if (entry.recipeId === input.recipeId) {
    return { ok: false, message: 'That meal already uses that recipe.' };
  }
  // The person decided about the leftovers they were shown. If the server now
  // finds a different set (or the step was skipped), send them back to look.
  // The shown ids are only compared, never used for a write.
  const current = dependents.map((d) => d.id).sort();
  const shown = input.leftoversStep ? [...input.shownLeftovers].sort() : [];
  if (current.length !== shown.length || current.some((id, i) => id !== shown[i])) {
    return { ok: false, message: CHANGED, review: { plannedOn: entry.plannedOn } };
  }
  const batch = step.hasBatch ? (input.batch ?? step.batch) : entry.batch;
  if (!BATCHES.includes(batch)) {
    return { ok: false, message: 'Choose a batch of ½, 1, 2, 3, or 4.' };
  }
  const batchChanged = step.hasBatch && batch !== entry.batch;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('plan_entries')
    .update(step.hasBatch ? { recipe_id: input.recipeId, batch } : { recipe_id: input.recipeId })
    .eq('id', entry.id)
    .select('planned_on');
  if (error) return { ok: false, message: describePlanError(error, 'swap plan entry') };
  const row = data[0];
  if (!row) return { ok: false, message: GONE };
  if (!batchChanged && dependents.length === 0) return { ok: true, plannedOn: row.planned_on };

  const failed = await followUp();
  if (failed === null) return { ok: true, plannedOn: row.planned_on };

  // Put the meal back as it was.
  const back = await supabase
    .from('plan_entries')
    .update(
      step.hasBatch
        ? { recipe_id: entry.recipeId, batch: entry.batch }
        : { recipe_id: entry.recipeId },
    )
    .eq('id', entry.id);
  if (back.error) {
    console.error('swap undo failed', { code: back.error.code });
    return {
      ok: false,
      message: `${failed} The meal was swapped, so check the week and fix it by hand.`,
    };
  }
  if (batchChanged) {
    const extrasBack = await supabase
      .from('plan_entries')
      .update({ batch: entry.batch })
      .eq('meal_id', entry.id);
    if (extrasBack.error) {
      console.error('swap undo of extras failed', { code: extrasBack.error.code });
      return {
        ok: false,
        message: `${failed} The meal was swapped, so check the week and fix it by hand.`,
      };
    }
  }
  return { ok: false, message: `${failed} The swap was not saved.` };

  /** The writes after the meal. A message when one fails, otherwise null. */
  async function followUp(): Promise<string | null> {
    if (batchChanged) {
      const extras = await supabase.from('plan_entries').update({ batch }).eq('meal_id', entry.id);
      if (extras.error) {
        return describePlanError(extras.error, 'swap batch of extras');
      }
    }
    if (dependents.length === 0) return null;
    const ids = dependents.map((d) => d.id);
    const result = input.keepLeftovers
      ? await supabase.from('plan_entries').update({ recipe_id: input.recipeId }).in('id', ids)
      : await supabase.from('plan_entries').delete().in('id', ids);
    if (result.error) {
      return `The leftovers could not be ${input.keepLeftovers ? 'moved to the new recipe' : 'removed'}. ${describePlanError(result.error, 'swap leftovers')}`;
    }
    return null;
  }
}
