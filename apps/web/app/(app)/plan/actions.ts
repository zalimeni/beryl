'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireRole } from '../../../lib/auth/session';
import { failure, type FormState } from '../../../lib/forms';
import { TAB_ROLES } from '../../../lib/nav/tabs';
import {
  parseAddExtraInput,
  parseAddInput,
  parseBatchInput,
  parseLeftoversInput,
  parseRemoveInput,
  parseSwapInput,
} from '../../../lib/plan/input';
import {
  addExtraEntry,
  addPlanEntry,
  removePlanEntry,
  setPlanBatch,
} from '../../../lib/plan/mutations';
import { swapPlanEntry, type SwapResult } from '../../../lib/plan/swap';
import { leftoversHref, swapStepHref, weekHref } from '../../../lib/plan/links';
import {
  freezeLeftovers,
  promptAfterCooked,
  planLeftovers,
} from '../../../lib/plan/leftovers-prompt';
import { parseLogInput, parseMarkPlannedInput, parseUndoInput } from '../../../lib/cooked/input';
import { logUnplannedCooked, markPlannedCooked, undoCooked } from '../../../lib/cooked/mutations';

// requireRole is a convenience here. Row-level security lets only admin and
// editor members write the plan, whatever the UI does.

/**
 * Put the chosen recipe on the plan. With a `swap` field it replaces the
 * recipe of that planned meal. With a `meal` field it adds the recipe as a
 * side or dessert to that meal. Otherwise it adds a meal to the day. On
 * success it goes back to the week, at the day.
 */
export async function pickRecipeAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireRole(TAB_ROLES.plan);
  const result = await pickResult(formData);
  // The leftovers are not what the person saw (#448): show the step again.
  if (!result.ok && 'review' in result) {
    const to = formData.get('recipe_id');
    const swap = formData.get('swap');
    if (typeof to === 'string' && typeof swap === 'string') {
      redirect(swapStepHref(result.review.plannedOn, swap, to, true));
    }
  }
  if (!result.ok) return failure(result.message);

  revalidatePath('/plan');
  // redirect() throws, so it must stay outside any try block.
  redirect(weekHref(result.plannedOn, result.plannedOn));
}

async function pickResult(formData: FormData): Promise<SwapResult> {
  if (formData.has('swap')) {
    const parsed = parseSwapInput(formData);
    return parsed.ok ? swapPlanEntry(parsed.value) : parsed;
  }
  if (formData.has('meal')) {
    const parsed = parseAddExtraInput(formData);
    return parsed.ok ? addExtraEntry(parsed.value) : parsed;
  }
  const parsed = parseAddInput(formData);
  return parsed.ok ? addPlanEntry(parsed.value) : parsed;
}

/** Take one meal, or one side or dessert, off the plan. Removing a meal removes its extras. */
export async function removeMealAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireRole(TAB_ROLES.plan);
  const parsed = parseRemoveInput(formData);
  if (!parsed.ok) return failure(parsed.message);
  const result = await removePlanEntry(parsed.value.entryId);
  if (!result.ok) return failure(result.message);
  revalidatePath('/plan');
  return { status: 'idle' };
}

/** Set the batch of one planned meal. Its sides and dessert follow. */
export async function setBatchAction(_previous: FormState, formData: FormData): Promise<FormState> {
  await requireRole(TAB_ROLES.plan);
  const parsed = parseBatchInput(formData);
  if (!parsed.ok) return failure(parsed.message);
  const result = await setPlanBatch(parsed.value);
  if (!result.ok) return failure(result.message);
  revalidatePath('/plan');
  return { status: 'idle' };
}

// The cooked log (#24). Recipe pages show the last cooked date, so they are
// revalidated too.
function revalidateCooked(): void {
  revalidatePath('/plan');
  revalidatePath('/recipes', 'layout');
}

/** Mark one planned meal cooked. The page shows the week again with it ticked. */
export async function markCookedAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireRole(TAB_ROLES.plan);
  const parsed = parseMarkPlannedInput(formData);
  if (!parsed.ok) return failure(parsed.message);
  const result = await markPlannedCooked(parsed.value.entryId);
  if (!result.ok) return failure(result.message);
  revalidateCooked();
  // With the household setting on, a cooked weeknight meal that made more
  // than the household eats opens the "Leftovers?" prompt (#372). With it
  // off, nothing changes. The prompt never blocks: it is a card on the week.
  const prompt = await promptAfterCooked(parsed.value.entryId);
  // redirect() throws, so it must stay outside any try block.
  if (prompt) redirect(leftoversHref(prompt.plannedOn, prompt.entryId));
  return { status: 'idle' };
}

/** Plan the cooked meal's recipe as Leftovers on a later day. */
export async function planLeftoversAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireRole(TAB_ROLES.plan);
  const parsed = parseLeftoversInput(formData);
  if (!parsed.ok) return failure(parsed.message);
  const result = await planLeftovers(parsed.value.entryId, parsed.value.on);
  if (!result.ok) return failure(result.message);
  revalidatePath('/plan');
  redirect(weekHref(parsed.value.on, parsed.value.on));
}

/** Note that the cooked meal's leftovers were frozen. Nothing is planned. */
export async function freezeLeftoversAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireRole(TAB_ROLES.plan);
  const parsed = parseMarkPlannedInput(formData);
  if (!parsed.ok) return failure(parsed.message);
  const result = await freezeLeftovers(parsed.value.entryId);
  if (!result.ok) return failure(result.message);
  revalidatePath('/plan');
  redirect(weekHref(result.plannedOn, result.plannedOn));
}

/** Undo one cooked meal, planned or not. */
export async function undoCookedAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireRole(TAB_ROLES.plan);
  const parsed = parseUndoInput(formData);
  if (!parsed.ok) return failure(parsed.message);
  const result = await undoCooked(parsed.value.cookedId);
  if (!result.ok) return failure(result.message);
  revalidateCooked();
  return { status: 'idle' };
}

/** Log a meal that was not planned on a day. On success it goes back to the week, at the day. */
export async function logCookedAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireRole(TAB_ROLES.plan);
  const parsed = parseLogInput(formData);
  if (!parsed.ok) return failure(parsed.message);
  const result = await logUnplannedCooked(parsed.value.recipeId, parsed.value.cookedOn);
  if (!result.ok) return failure(result.message);
  revalidateCooked();
  redirect(weekHref(result.cookedOn, result.cookedOn));
}
