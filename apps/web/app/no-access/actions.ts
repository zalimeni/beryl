'use server';

import { redirect } from 'next/navigation';
import { failure, type FormState } from '../../lib/forms';
import { createClient } from '../../lib/supabase/server';

/**
 * Make the caller the first admin. The database function decides: it works
 * only while there are no members, and raises otherwise.
 */
export async function claimAdmin(): Promise<FormState> {
  const supabase = await createClient();
  const { error } = await supabase.rpc('claim_first_admin');
  if (error) {
    console.error('claim_first_admin failed', { code: error.code });
    return failure(
      'Could not claim admin. This household may already have an admin. Ask them to add you.',
    );
  }
  redirect('/');
}
