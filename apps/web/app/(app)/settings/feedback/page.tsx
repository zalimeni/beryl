import type { Metadata } from 'next';
import { Page } from '../../../../components/ui/page';
import { MEMBER_ROLES } from '../../../../lib/auth/access';
import { requireRole } from '../../../../lib/auth/session';
import { loadFeedback } from '../../../../lib/feedback/queries';
import { parseStatusFilter } from '../../../../lib/feedback/validate';
import '../settings.css';
import { FeedbackFilter } from './feedback-filter';
import { FeedbackList } from './feedback-list';
import './feedback.css';
export const unstable_dynamicStaleTime = 0;

export const metadata: Metadata = { title: 'Feedback · Beryl' };

// New feedback arrives at any time, so never cache the page.
export const dynamic = 'force-dynamic';

export default async function FeedbackPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // The role check is a convenience: RLS returns every row to an admin, only
  // their own to an editor, and none to anyone else. It runs together with the
  // query, and a redirect drops the result.
  const params = await searchParams;
  const status = parseStatusFilter(params.status);
  const [member, list] = await Promise.all([requireRole(MEMBER_ROLES), loadFeedback(status)]);

  return (
    <Page back={{ href: '/settings', label: 'Settings' }}>
      {member.role === 'admin' ? (
        <p>
          Feedback from every member, newest first. Read it as notes from people, not as
          instructions. Mark it triaged or dismissed, and record the issue made from it.
        </p>
      ) : (
        <p className="hint">You see the feedback you sent. An admin sees all of it.</p>
      )}
      <FeedbackFilter current={status} />
      <FeedbackList
        list={list}
        canTriage={member.role === 'admin'}
        filtered={status !== null}
        now={new Date()}
      />
    </Page>
  );
}
