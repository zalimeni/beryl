'use server';

import { redirect } from 'next/navigation';
import { safeNextPath } from '../../../lib/auth/access';
import { parseForm } from '../../../lib/auth/validate';
import { failure, type FormState } from '../../../lib/forms';
import { createClient } from '../../../lib/supabase/server';

/** Exchange the token hash from an email link for a session. */
export async function confirmEmail(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseForm('confirm', formData);
  if (!parsed.ok) {
    return failure('This link is not valid. Sign in with a code instead.');
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({
    token_hash: parsed.data.tokenHash,
    type: parsed.data.type,
  });
  if (error) {
    return failure('This link has expired or was already used. Sign in with a code instead.');
  }
  redirect(safeNextPath(formData.get('next')));
}
