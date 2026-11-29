'use server';

import { revalidatePath } from 'next/cache';
import { MEMBER_ROLES } from '../../../../lib/auth/access';
import { requireRole } from '../../../../lib/auth/session';
import {
  parseAppVersion,
  parseFeedbackBody,
  parseIssueNumber,
  parsePagePath,
  isFeedbackStatus,
} from '../../../../lib/feedback/validate';
import { failure, success, type FormState } from '../../../../lib/forms';
import { createGroceriesClient, describeDbError } from '../../../../lib/groceries/db';
import { parseId } from '../../../../lib/groceries/validate';

const PATH = '/settings/feedback';

/**
 * Send feedback. Any member may. The text, the page path, and the version are
 * the only columns a person can write: the database sets who sent it, when,
 * and the status. The path and version come from the browser, so they are
 * checked as text and nothing more.
 */
export async function sendFeedback(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireRole(MEMBER_ROLES);
  const body = parseFeedbackBody(formData.get('body'));
  if (!body.ok) return failure(body.message);

  const supabase = await createGroceriesClient();
  const { error } = await supabase.from('feedback').insert({
    body: body.value,
    page_path: parsePagePath(formData.get('page_path')),
    app_version: parseAppVersion(formData.get('app_version')),
  });
  if (error) return failure(describeDbError(error, 'send feedback'));
  revalidatePath(PATH);
  return success('Feedback sent. Thank you.');
}

const INTENTS = ['new', 'triaged', 'dismissed', 'issue'] as const;

/**
 * Triage one piece of feedback, as an admin. The button pressed decides what
 * changes: a status, or only the issue number. RLS lets only an admin update,
 * so another role finds no row.
 */
export async function triageFeedback(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireRole(['admin']);
  const id = parseId(formData.get('id'));
  if (id === null) return failure('That feedback was not found.');
  const intent = formData.get('intent');
  if (typeof intent !== 'string' || !(INTENTS as readonly string[]).includes(intent)) {
    return failure('Choose what to do with it.');
  }

  let change: { status: 'new' | 'triaged' | 'dismissed' } | { issue_number: number | null };
  if (intent === 'issue') {
    const issue = parseIssueNumber(formData.get('issue_number'));
    if (!issue.ok) return failure(issue.message);
    change = { issue_number: issue.value };
  } else if (isFeedbackStatus(intent)) {
    change = { status: intent };
  } else {
    return failure('Choose what to do with it.');
  }

  const supabase = await createGroceriesClient();
  const { data, error } = await supabase.from('feedback').update(change).eq('id', id).select('id');
  if (error) return failure(describeDbError(error, 'triage feedback'));
  if (data.length === 0) return failure('That feedback was not found.');
  revalidatePath(PATH);
  return success(intent === 'issue' ? 'Issue number saved.' : 'Saved.');
}
