'use server';

import { redirect } from 'next/navigation';
import { failure, type FormState } from '../../lib/forms';
import { createPreferencesClient } from '../../lib/preferences/client';
import { fillEmptyTimeZone } from '../../lib/preferences/time-zone';
import { createClient } from '../../lib/supabase/server';

/**
 * Make the caller the first admin. The database function decides: it works
 * only while there are no members, and raises otherwise. The form also sends
 * the browser's time zone. The new admin's zone fills the household's, which
 * is empty on a new household, so "today" is right from the first page.
 */
export async function claimAdmin(_prev: FormState, formData: FormData): Promise<FormState> {
  const supabase = await createClient();
  const { error } = await supabase.rpc('claim_first_admin');
  if (error) {
    console.error('claim_first_admin failed', { code: error.code });
    return failure(
      'Could not claim admin. This household may already have an admin. Ask them to add you.',
    );
  }
  // Now an admin, so the update passes row-level security. A failure is
  // logged and ignored: the app layout fills the zone on the next page.
  const result = await fillEmptyTimeZone(
    await createPreferencesClient(),
    'admin',
    formData.get('timezone'),
  );
  if (result === 'failed') {
    console.error('fill time zone after claim failed');
  }
  redirect('/');
}
