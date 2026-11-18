'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireRole } from '../../../lib/auth/session';
import { failure, type FormState } from '../../../lib/forms';
import { TAB_ROLES } from '../../../lib/nav/tabs';
import { parseAddInput, parseRemoveInput, parseSwapInput } from '../../../lib/plan/input';
import { addPlanEntry, removePlanEntry, swapPlanEntry } from '../../../lib/plan/mutations';
import { weekHref } from '../../../lib/plan/links';
import { parseLogInput, parseMarkPlannedInput, parseUndoInput } from '../../../lib/cooked/input';
import { logUnplannedCooked, markPlannedCooked, undoCooked } from '../../../lib/cooked/mutations';

// requireRole is a convenience here. Row-level security lets only admin and
// editor members write the plan, whatever the UI does.

/**
 * Put the chosen recipe on the plan. With a `swap` field it replaces the
 * recipe of that planned meal; otherwise it adds a meal to the day. On
 * success it goes back to the week, at the day.
 */
export async function pickRecipeAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireRole(TAB_ROLES.plan);
  const isSwap = formData.has('swap');
  const parsed = isSwap ? parseSwapInput(formData) : parseAddInput(formData);
  if (!parsed.ok) return failure(parsed.message);

  const result =
    'entryId' in parsed.value
      ? await swapPlanEntry(parsed.value)
      : await addPlanEntry(parsed.value);
  if (!result.ok) return failure(result.message);

  revalidatePath('/plan');
  // redirect() throws, so it must stay outside any try block.
  redirect(weekHref(result.plannedOn, result.plannedOn));
}

/** Take one meal off the plan. The page shows the week again without it. */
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
  return { status: 'idle' };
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
