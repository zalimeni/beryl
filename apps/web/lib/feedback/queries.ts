import 'server-only';
import { createClient } from '../supabase/server';
import { FEEDBACK_PAGE_SIZE, type FeedbackList } from './types';
import type { FeedbackStatus } from './validate';

/**
 * Feedback, newest first, optionally one status. RLS returns every row to an
 * admin and only their own to an editor. The text is untrusted: callers show
 * it as plain text only.
 */
export async function loadFeedback(status: FeedbackStatus | null): Promise<FeedbackList> {
  const supabase = await createClient();
  let query = supabase
    .from('feedback')
    .select(
      'id, created_by, created_at, page_path, body, app_version, status, issue_number, kind, recipe_id, recipes(title)',
    )
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(FEEDBACK_PAGE_SIZE + 1);
  if (status !== null) query = query.eq('status', status);

  const [feedback, members] = await Promise.all([
    query,
    supabase.from('members').select('user_id, display_name'),
  ]);
  if (feedback.error) throw new Error('load feedback', { cause: feedback.error });
  if (members.error) throw new Error('load feedback senders', { cause: members.error });

  const rows = feedback.data ?? [];
  const senders = new Map<string, string>();
  for (const member of members.data ?? []) {
    if (member.display_name) senders.set(member.user_id, member.display_name);
  }
  return {
    items: rows.slice(0, FEEDBACK_PAGE_SIZE).map(({ recipes, ...row }) => ({
      ...row,
      recipe_title: recipes?.title ?? null,
    })),
    more: rows.length > FEEDBACK_PAGE_SIZE,
    senders,
  };
}
