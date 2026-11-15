import type { Metadata } from 'next';
import { Page } from '../../../../components/ui/page';
import { ROLE_LABELS } from '../../../../lib/auth/access';
import { requireRole } from '../../../../lib/auth/session';
import { createClient } from '../../../../lib/supabase/server';
import '../settings.css';
import { AddMemberForm, MemberRow } from './member-forms';

export const metadata: Metadata = { title: 'Members · Beryl' };

export default async function MembersPage() {
  const supabase = await createClient();
  // The role check is a convenience: RLS returns only the admin's own row to
  // anyone else. It runs together with the query, and a redirect drops the result.
  const [me, { data: members, error }] = await Promise.all([
    requireRole(['admin']),
    supabase.from('members').select('user_id, role, display_name').order('created_at'),
  ]);
  if (error) {
    throw new Error('load members', { cause: error });
  }

  return (
    <Page title="Members" back={{ href: '/settings', label: 'Settings' }}>
      <p>
        {ROLE_LABELS.admin}s manage members. {ROLE_LABELS.editor}s manage recipes, plans, and
        groceries. {ROLE_LABELS.groceries} members use the grocery list only.
      </p>
      <ul className="members">
        {members.map((member) => (
          <MemberRow
            key={member.user_id}
            userId={member.user_id}
            role={member.role}
            name={
              (member.display_name ?? 'Unnamed member') +
              (member.user_id === me.userId ? ' (you)' : '')
            }
          />
        ))}
      </ul>
      <h2>Add a member</h2>
      <p>
        First create their account in the Supabase dashboard, with a confirmed email. Then enter
        that email here and choose a role. They can sign in straight away.
      </p>
      <AddMemberForm />
    </Page>
  );
}
