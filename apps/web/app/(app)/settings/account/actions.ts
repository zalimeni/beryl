'use server';

import { describeChangePasswordError } from '../../../../lib/auth/messages';
import { requireSignedIn } from '../../../../lib/auth/session';
import { parseForm, PASSWORD_MAX_BYTES, PASSWORD_MIN_LENGTH } from '../../../../lib/auth/validate';
import { failure, success, type FormState } from '../../../../lib/forms';
import { createClient } from '../../../../lib/supabase/server';

const FIELD_MESSAGES: Readonly<Record<string, string>> = {
  password: `Use at least ${PASSWORD_MIN_LENGTH} characters. Very long passwords (over ${PASSWORD_MAX_BYTES} bytes) do not work.`,
  confirm: 'The two passwords do not match.',
};

/**
 * Set a new password for the signed-in user. Supabase changes only the
 * caller's own account: the session decides whose password changes.
 */
export async function changePassword(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireSignedIn();
  const parsed = parseForm('changePassword', formData);
  if (!parsed.ok) {
    return failure(
      parsed.fields.map((field) => FIELD_MESSAGES[field] ?? 'Check the form.').join(' '),
    );
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    const described = describeChangePasswordError(error.code);
    if (!described.expected) {
      console.error('account: change password failed', { code: error.code, status: error.status });
    }
    return failure(described.message);
  }
  return success('Password changed. Use it next time you sign in.');
}
