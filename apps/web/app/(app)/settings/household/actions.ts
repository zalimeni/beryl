'use server';

import { revalidatePath } from 'next/cache';
import { requireRole } from '../../../../lib/auth/session';
import { describeDbError, isUnknownTimeZoneError } from '../../../../lib/preferences/errors';
import { createPreferencesClient } from '../../../../lib/preferences/client';
import { errorState, successState, type PrefFormState } from '../../../../lib/preferences/state';
import {
  echoValues,
  HOUSEHOLD_FIELDS,
  parseHouseholdForm,
  TIME_ZONE_MESSAGE,
} from '../../../../lib/preferences/validate';
import { VOICE } from '../../../../lib/voice/phrases';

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
      timezone: input.timezone,
      option_count: input.optionCount,
      recency_window_days: input.recencyWindowDays,
      stock_check_days: input.stockCheckDays,
      ask_leftovers: input.askLeftovers,
      stock_mode: input.stockMode,
    })
    .eq('id', true)
    .select('id');
  if (error) {
    console.error('save household settings failed', { code: error.code });
    // The form checks the name against the runtime's list, which can know a
    // zone that the database's time zone data lacks. The database has the last word.
    if (isUnknownTimeZoneError(error)) {
      return errorState(
        'Some values need attention. Nothing was saved.',
        { timezone: TIME_ZONE_MESSAGE },
        echoValues(formData, HOUSEHOLD_FIELDS, ['cookingDays']),
      );
    }
    return errorState(describeDbError(error));
  }
  if (data.length === 0) {
    return errorState('The settings were not found, or you cannot change them.');
  }

  revalidatePath(PATH);
  return successState(`${VOICE.thereWeAre} Household settings saved.`);
}
