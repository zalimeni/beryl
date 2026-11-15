'use server';

import { revalidatePath } from 'next/cache';
import { requireRole } from '../../../lib/auth/session';
import { parseForm } from '../../../lib/auth/validate';
import { EnvError } from '../../../lib/env';
import { failure, success, type FormState } from '../../../lib/forms';
import { createAdminClient } from '../../../lib/supabase/admin';
import { createClient } from '../../../lib/supabase/server';

const PATH = '/settings/members';

// Raised by the members_keep_last_admin trigger.
const LAST_ADMIN_MESSAGE = 'cannot remove or demote the last admin';

function describeDbError(error: { code?: string; message: string }): string {
  if (error.message === LAST_ADMIN_MESSAGE) {
    return 'You cannot remove or demote the last admin. Make another member an admin first.';
  }
  if (error.code === '42501') {
    return 'You do not have permission to do that.';
  }
  console.error('members action failed', { code: error.code });
  return 'Something went wrong. Try again.';
}

/**
 * Change a member's role. requireRole is a convenience here: RLS lets only
 * admins update members, and the database blocks demoting the last admin.
 */
export async function changeRole(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireRole(['admin']);
  const parsed = parseForm('changeRole', formData);
  if (!parsed.ok) {
    return failure('Choose a valid role.');
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('members')
    .update({ role: parsed.data.role })
    .eq('user_id', parsed.data.userId)
    .select('user_id');
  if (error) {
    return failure(describeDbError(error));
  }
  if (data.length === 0) {
    return failure('That member was not found, or you cannot change them.');
  }
  revalidatePath(PATH);
  return success('Role updated.');
}

/** Remove a member. Their sign-in still exists but has no access. */
export async function removeMember(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireRole(['admin']);
  const parsed = parseForm('removeMember', formData);
  if (!parsed.ok) {
    return failure('That member was not found.');
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('members')
    .delete()
    .eq('user_id', parsed.data.userId)
    .select('user_id');
  if (error) {
    return failure(describeDbError(error));
  }
  if (data.length === 0) {
    return failure('That member was not found, or you cannot remove them.');
  }
  revalidatePath(PATH);
  return success('Member removed.');
}

/**
 * Invite someone by email and add them as a member.
 *
 * Sending the invite needs the secret key, which bypasses RLS. So the
 * requireRole call below is the real authorization check for that step,
 * not just a convenience. The members row is then inserted with the
 * caller's own client, so RLS checks it again.
 */
export async function inviteMember(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireRole(['admin']);
  const parsed = parseForm('invite', formData);
  if (!parsed.ok) {
    const messages: Record<string, string> = {
      email: 'Enter a valid email address.',
      displayName: 'Enter a name of up to 80 characters.',
      role: 'Choose a role.',
    };
    return failure(parsed.fields.map((field) => messages[field] ?? 'Check the form.').join(' '));
  }
  const { email, displayName, role } = parsed.data;

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch (error) {
    if (error instanceof EnvError) {
      console.error(error.message);
      return failure('Inviting is not set up on this server. See docs/configuration.md.');
    }
    throw error;
  }

  const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email);
  if (inviteError || !invited.user) {
    if (inviteError?.code === 'email_exists' || inviteError?.code === 'user_already_exists') {
      return failure(
        'That email already has an account, so it cannot be invited again. See docs/auth.md.',
      );
    }
    console.error('invite failed', { code: inviteError?.code, status: inviteError?.status });
    return failure('Could not send the invite. Try again.');
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from('members')
    .insert({ user_id: invited.user.id, role, display_name: displayName });
  if (error) {
    return failure(`The invite was sent, but adding the member failed. ${describeDbError(error)}`);
  }
  revalidatePath(PATH);
  return success(`Invite sent. ${displayName} can sign in once they accept it.`);
}
