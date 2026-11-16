'use server';

import type { SupabaseClient } from '@supabase/supabase-js';
import { localDate, noteExpiry, weekEndsOnFor } from '@beryl/core';
import { revalidatePath } from 'next/cache';
import { requireRole } from '../../../../lib/auth/session';
import { createPreferencesClient } from '../../../../lib/preferences/client';
import { describeDbError } from '../../../../lib/preferences/errors';
import { errorState, successState, type PrefFormState } from '../../../../lib/preferences/state';
import {
  echoValues,
  NOTE_FIELDS,
  parseIdForm,
  parseNoteForm,
  parsePreferenceEditForm,
  parsePreferenceForm,
  parseTogglePreferenceForm,
  PREFERENCE_FIELDS,
} from '../../../../lib/preferences/validate';
import type { PreferencesDatabase } from '../../../../lib/supabase/types/preferences';
import { VOICE } from '../../../../lib/voice/phrases';

// Every action starts with requireRole, which is a convenience: it decides
// where to redirect. Row-level security is what refuses a request from the
// wrong role, and the database re-checks every value.

const PATH = '/settings/preferences';
const ALLOWED = ['admin', 'editor'] as const;

type Client = SupabaseClient<PreferencesDatabase>;
type Lookup = { ok: true; id: string | null } | { ok: false; state: PrefFormState };

/**
 * Find the canonical ingredient with this name. A null name means the rule
 * names no ingredient. An unknown name is a field error.
 */
async function lookupIngredient(
  supabase: Client,
  name: string | null,
  formData: FormData,
): Promise<Lookup> {
  if (name === null) return { ok: true, id: null };
  const { data, error } = await supabase
    .from('canonical_ingredients')
    .select('id')
    .eq('name', name)
    .maybeSingle();
  if (error) {
    console.error('look up ingredient failed', { code: error.code });
    return { ok: false, state: errorState(describeDbError(error)) };
  }
  if (!data) {
    return {
      ok: false,
      state: errorState(
        'Choose an ingredient from the list.',
        { ingredient: 'Choose an ingredient from the list.' },
        echoValues(formData, PREFERENCE_FIELDS),
      ),
    };
  }
  return { ok: true, id: data.id };
}

function invalid(
  errors: Readonly<Record<string, string>>,
  formData: FormData,
  fields: readonly string[],
): PrefFormState {
  return errorState(
    'Some values need attention. Nothing was saved.',
    errors,
    echoValues(formData, fields),
  );
}

export async function addPreference(
  _prev: PrefFormState,
  formData: FormData,
): Promise<PrefFormState> {
  await requireRole(ALLOWED);
  const parsed = parsePreferenceForm(formData);
  if (!parsed.ok) return invalid(parsed.errors, formData, PREFERENCE_FIELDS);

  const supabase = await createPreferencesClient();
  const ingredient = await lookupIngredient(supabase, parsed.data.ingredient, formData);
  if (!ingredient.ok) return ingredient.state;

  const { error } = await supabase.from('preferences').insert({
    rule_text: parsed.data.ruleText,
    canonical_ingredient_id: ingredient.id,
    rule_type: parsed.data.ruleType,
  });
  if (error) {
    console.error('add preference failed', { code: error.code });
    return errorState(describeDbError(error));
  }
  revalidatePath(PATH);
  return successState(`${VOICE.noted} Preference added.`);
}

export async function updatePreference(
  _prev: PrefFormState,
  formData: FormData,
): Promise<PrefFormState> {
  await requireRole(ALLOWED);
  const parsed = parsePreferenceEditForm(formData);
  if (!parsed.ok) return invalid(parsed.errors, formData, PREFERENCE_FIELDS);

  const supabase = await createPreferencesClient();
  const ingredient = await lookupIngredient(supabase, parsed.data.ingredient, formData);
  if (!ingredient.ok) return ingredient.state;

  const { data, error } = await supabase
    .from('preferences')
    .update({
      rule_text: parsed.data.ruleText,
      canonical_ingredient_id: ingredient.id,
      rule_type: parsed.data.ruleType,
    })
    .eq('id', parsed.data.id)
    .select('id');
  if (error) {
    console.error('update preference failed', { code: error.code });
    return errorState(describeDbError(error));
  }
  if (data.length === 0) {
    return errorState('That preference was not found, or you cannot change it.');
  }
  revalidatePath(PATH);
  return successState(`${VOICE.thereWeAre} Preference saved.`);
}

export async function togglePreference(
  _prev: PrefFormState,
  formData: FormData,
): Promise<PrefFormState> {
  await requireRole(ALLOWED);
  const parsed = parseTogglePreferenceForm(formData);
  if (!parsed.ok) return errorState('That preference was not found.');

  const supabase = await createPreferencesClient();
  const { data, error } = await supabase
    .from('preferences')
    .update({ active: parsed.data.active })
    .eq('id', parsed.data.id)
    .select('id');
  if (error) {
    console.error('toggle preference failed', { code: error.code });
    return errorState(describeDbError(error));
  }
  if (data.length === 0) {
    return errorState('That preference was not found, or you cannot change it.');
  }
  revalidatePath(PATH);
  return successState(parsed.data.active ? 'Preference turned on.' : 'Preference turned off.');
}

export async function deletePreference(
  _prev: PrefFormState,
  formData: FormData,
): Promise<PrefFormState> {
  await requireRole(ALLOWED);
  const parsed = parseIdForm(formData);
  if (!parsed.ok) return errorState('That preference was not found.');

  const supabase = await createPreferencesClient();
  const { data, error } = await supabase
    .from('preferences')
    .delete()
    .eq('id', parsed.data.id)
    .select('id');
  if (error) {
    console.error('delete preference failed', { code: error.code });
    return errorState(describeDbError(error));
  }
  if (data.length === 0) {
    return errorState('That preference was not found, or you cannot delete it.');
  }
  revalidatePath(PATH);
  return successState('Preference deleted.');
}

/**
 * Add a temporary note. The expiry comes from the household's planning day
 * and the household's local date, never from the form: a week ends on the day
 * before the planning day, or on Sunday when none is set. The local date
 * uses the household time zone, or UTC when none is set.
 */
export async function addNote(_prev: PrefFormState, formData: FormData): Promise<PrefFormState> {
  await requireRole(ALLOWED);
  const parsed = parseNoteForm(formData);
  if (!parsed.ok) return invalid(parsed.errors, formData, NOTE_FIELDS);

  const supabase = await createPreferencesClient();
  const { data: settings, error: settingsError } = await supabase
    .from('household_settings')
    .select('planning_day, timezone')
    .maybeSingle();
  if (settingsError) {
    console.error('load household settings failed', { code: settingsError.code });
    return errorState(describeDbError(settingsError));
  }

  const today = localDate(new Date(), settings?.timezone);
  const expiresOn = noteExpiry(parsed.data.expiry, today, weekEndsOnFor(settings?.planning_day));

  const { error } = await supabase
    .from('preference_notes')
    .insert({ note_text: parsed.data.noteText, expires_on: expiresOn });
  if (error) {
    console.error('add note failed', { code: error.code });
    return errorState(describeDbError(error));
  }
  revalidatePath(PATH);
  return successState(`${VOICE.noted} Note added.`);
}

export async function deleteNote(_prev: PrefFormState, formData: FormData): Promise<PrefFormState> {
  await requireRole(ALLOWED);
  const parsed = parseIdForm(formData);
  if (!parsed.ok) return errorState('That note was not found.');

  const supabase = await createPreferencesClient();
  const { data, error } = await supabase
    .from('preference_notes')
    .delete()
    .eq('id', parsed.data.id)
    .select('id');
  if (error) {
    console.error('delete note failed', { code: error.code });
    return errorState(describeDbError(error));
  }
  if (data.length === 0) {
    return errorState('That note was not found, or you cannot delete it.');
  }
  revalidatePath(PATH);
  return successState('Note deleted.');
}
