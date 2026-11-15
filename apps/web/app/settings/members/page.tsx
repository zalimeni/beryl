import type { Metadata } from 'next';
import Link from 'next/link';
import { SiteHeader } from '../../../components/site-header';
import { Page } from '../../../components/ui/page';
import { ROLE_LABELS } from '../../../lib/auth/access';
import { requireRole } from '../../../lib/auth/session';
import { createClient } from '../../../lib/supabase/server';
import '../settings.css';
import { AddMemberForm, MemberRow } from './member-forms';

export const metadata: Metadata = { title: 'Members · Beryl' };

export default async function MembersPage() {
  // Convenience check. RLS returns only the admin's own row to anyone else.
  const me = await requireRole(['admin']);

  const supabase = await createClient();
  const { data: members, error } = await supabase
    .from('members')
    .select('user_id, role, display_name')
    .order('created_at');
  if (error) {
    throw new Error('load members', { cause: error });
  }

  return (
    <>
      <SiteHeader role={me.role} />
      <Page title="Members">
        <p>
          <Link href="/settings" className="link-block">
            Settings
          </Link>
        </p>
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
    </>
  );
}
