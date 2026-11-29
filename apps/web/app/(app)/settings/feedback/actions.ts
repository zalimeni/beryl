'use server';

import { revalidatePath } from 'next/cache';
import { MEMBER_ROLES } from '../../../../lib/auth/access';
import { requireRole } from '../../../../lib/auth/session';
import { buildImportPayload } from '../../../../lib/feedback/import-payload';
import { payloadText } from '../../../../lib/feedback/payload';
import {
  defaultImportBody,
  isFeedbackStatus,
  isImportKind,
  parseAppVersion,
  parseFeedbackBody,
  parseIssueNumber,
  parseKind,
  parseOptionalNotes,
  parsePagePath,
  parseRecipeId,
} from '../../../../lib/feedback/validate';
import type { Json } from '../../../../lib/supabase/database.types';
import { failure, success, type FormState } from '../../../../lib/forms';
import { createGroceriesClient, describeDbError } from '../../../../lib/groceries/db';
import { parseId } from '../../../../lib/groceries/validate';

const PATH = '/settings/feedback';

/**
 * Send feedback. Any member may. The text, the page path, and the version are
 * the only free columns: the database sets who sent it, when, and the status.
 * The path and version come from the browser, so they are checked as text and
 * nothing more. For an import report (`kind` and `recipe_id` in the form), the
 * notes are optional and the data is built here, from the database. The
 * browser sends no data, only the kind and a recipe id.
 */
export async function sendFeedback(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireRole(MEMBER_ROLES);
  const kind = parseKind(formData.get('kind'));
  const row = {
    page_path: parsePagePath(formData.get('page_path')),
    app_version: parseAppVersion(formData.get('app_version')),
  };

  const supabase = await createGroceriesClient();
  if (!isImportKind(kind)) {
    const body = parseFeedbackBody(formData.get('body'));
    if (!body.ok) return failure(body.message);
    const { error } = await supabase.from('feedback').insert({ ...row, body: body.value });
    if (error) return failure(describeDbError(error, 'send feedback'));
    revalidatePath(PATH);
    return success('Feedback sent. Thank you.');
  }

  const notes = parseOptionalNotes(formData.get('body'));
  if (!notes.ok) return failure(notes.message);
  const rawRecipe = formData.get('recipe_id');
  const recipeId = parseRecipeId(rawRecipe);
  if (rawRecipe !== null && rawRecipe !== '' && recipeId === null) {
    return failure('That recipe was not found. It may have been deleted.');
  }
  if (kind === 'import_fixes' && recipeId === null) return failure('Choose a recipe to share.');
  const built = await buildImportPayload(kind, recipeId, parseRecipeId(formData.get('item_id')));
  if (!built.ok) return failure(built.message);
  const { error } = await supabase.from('feedback').insert({
    ...row,
    kind,
    recipe_id: recipeId,
    payload: built.payload as unknown as Json,
    body: notes.value === '' ? defaultImportBody(kind) : notes.value,
  });
  if (error) return failure(describeDbError(error, 'send import feedback'));
  revalidatePath(PATH);
  return success(
    kind === 'import_fixes' ? 'Fixes shared. Thank you.' : 'Import reported. Thank you.',
  );
}

/**
 * The data of one import report, as plain text for the triage list. Loaded
 * when "Show data" is pressed, so the list stays small. RLS decides who may
 * read the row: an admin any, an editor their own.
 */
export async function loadFeedbackDataAction(id: unknown): Promise<string | null> {
  await requireRole(MEMBER_ROLES);
  const feedbackId = parseId(typeof id === 'string' ? id : null);
  if (feedbackId === null) return null;
  const supabase = await createGroceriesClient();
  const { data, error } = await supabase
    .from('feedback')
    .select('payload')
    .eq('id', feedbackId)
    .maybeSingle();
  if (error) {
    console.error('load feedback data failed', { code: error.code });
    return null;
  }
  return data?.payload == null ? null : payloadText(data.payload);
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
  let triageNew = false;
  if (intent === 'issue') {
    const issue = parseIssueNumber(formData.get('issue_number'));
    if (!issue.ok) return failure(issue.message);
    change = { issue_number: issue.value };
    // An issue made from new feedback means it is triaged. Other statuses stay.
    triageNew = issue.value !== null;
  } else if (isFeedbackStatus(intent)) {
    change = { status: intent };
  } else {
    return failure('Choose what to do with it.');
  }

  const supabase = await createGroceriesClient();
  const { data, error } = await supabase.from('feedback').update(change).eq('id', id).select('id');
  if (error) return failure(describeDbError(error, 'triage feedback'));
  if (data.length === 0) return failure('That feedback was not found.');
  if (triageNew) {
    const moved = await supabase
      .from('feedback')
      .update({ status: 'triaged' })
      .eq('id', id)
      .eq('status', 'new');
    if (moved.error) return failure(describeDbError(moved.error, 'triage feedback'));
  }
  revalidatePath(PATH);
  return success(intent === 'issue' ? 'Issue number saved.' : 'Saved.');
}
