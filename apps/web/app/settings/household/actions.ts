'use server';

import { revalidatePath } from 'next/cache';
import { requireRole } from '../../../lib/auth/session';
import { describeDbError } from '../../../lib/preferences/errors';
import { createPreferencesClient } from '../../../lib/preferences/client';
import { errorState, successState, type PrefFormState } from '../../../lib/preferences/state';
import {
  echoValues,
  HOUSEHOLD_FIELDS,
  parseHouseholdForm,
} from '../../../lib/preferences/validate';

const PATH = '/settings/household';

/**
 * Save the household settings. requireRole is a convenience here: RLS lets
 * only admins and editors update the row, and the database re-checks every range.
 */
export async function saveHousehold(
  _prev: PrefFormState,
  formData: FormData,
): Promise<PrefFormState> {
  await requireRole(['admin', 'editor']);

  const parsed = parseHouseholdForm(formData);
  if (!parsed.ok) {
    return errorState(
      'Some values need attention. Nothing was saved.',
      parsed.errors,
      echoValues(formData, HOUSEHOLD_FIELDS, ['cookingDays']),
    );
  }
  const input = parsed.data;

  const supabase = await createPreferencesClient();
  const { data, error } = await supabase
    .from('household_settings')
    .update({
      adults: input.adults,
      children: input.children,
      min_servings: input.minServings,
      active_minutes_limit: input.activeMinutesLimit,
      cooking_days: input.cookingDays,
      planning_day: input.planningDay,
      option_count: input.optionCount,
      recency_window_days: input.recencyWindowDays,
    })
    .eq('id', true)
    .select('id');
  if (error) {
    console.error('save household settings failed', { code: error.code });
    return errorState(describeDbError(error));
  }
  if (data.length === 0) {
    return errorState('The settings were not found, or you cannot change them.');
  }

  revalidatePath(PATH);
  return successState('Household settings saved.');
}
