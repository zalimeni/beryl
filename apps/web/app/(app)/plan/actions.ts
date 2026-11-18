'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireRole } from '../../../lib/auth/session';
import { failure, type FormState } from '../../../lib/forms';
import { TAB_ROLES } from '../../../lib/nav/tabs';
import { parseAddInput, parseRemoveInput, parseSwapInput } from '../../../lib/plan/input';
import { addPlanEntry, removePlanEntry, swapPlanEntry } from '../../../lib/plan/mutations';
import { weekHref } from '../../../lib/plan/links';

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
