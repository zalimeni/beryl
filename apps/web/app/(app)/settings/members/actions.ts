'use server';

import { revalidatePath } from 'next/cache';
import { ROLE_LABELS } from '../../../../lib/auth/access';
import { describeMemberError } from '../../../../lib/auth/messages';
import { requireRole } from '../../../../lib/auth/session';
import { parseForm } from '../../../../lib/auth/validate';
import { failure, success, type FormState } from '../../../../lib/forms';
import { createClient } from '../../../../lib/supabase/server';
import { withMemberFunctions } from '../../../../lib/supabase/types/members';

const PATH = '/settings/members';

function describeDbError(action: string, error: { code?: string; message: string }): string {
  const described = describeMemberError(error);
  if (!described.expected) {
    console.error(`members: ${action} failed`, { code: error.code });
  }
  return described.message;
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
    return failure(describeDbError('change role', error));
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
    return failure(describeDbError('remove member', error));
  }
  if (data.length === 0) {
    return failure('That member was not found, or you cannot remove them.');
  }
  revalidatePath(PATH);
  return success('Member removed.');
}

const ADD_FIELD_MESSAGES: Readonly<Record<string, string>> = {
  email: 'Enter a valid email address.',
  displayName: 'Enter a name of up to 80 characters, or leave it blank.',
  role: 'Choose a role.',
};

/**
 * Add an existing account as a member, by its email. The account must
 * already exist in Supabase Auth with a confirmed email.
 *
 * The add_member_by_email() database function does the real work and the
 * real check: it runs as the caller and refuses anyone who is not an admin.
 * requireRole here only redirects people who should not see the page.
 */
export async function addMember(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireRole(['admin']);
  const parsed = parseForm('addMember', formData);
  if (!parsed.ok) {
    return failure(
      parsed.fields.map((field) => ADD_FIELD_MESSAGES[field] ?? 'Check the form.').join(' '),
    );
  }
  const { email, role, displayName } = parsed.data;

  const supabase = withMemberFunctions(await createClient());
  const { error } = await supabase.rpc('add_member_by_email', {
    member_email: email,
    member_role: role,
    member_display_name: displayName,
  });
  if (error) {
    return failure(describeDbError('add member', error));
  }
  revalidatePath(PATH);
  return success(`Added ${displayName ?? email} as ${ROLE_LABELS[role]}.`);
}
