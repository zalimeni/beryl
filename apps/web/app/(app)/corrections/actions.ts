'use server';

import { revalidatePath } from 'next/cache';
import { requireRole } from '../../../lib/auth/session';
import { findIngredient } from '../../../lib/attention/mutations';
import { fixLine, reportWrongLine } from '../../../lib/corrections/mutations';
import {
  parseFixForm,
  parseLineId,
  readFixValues,
  type FixFormState,
  type ReportState,
} from '../../../lib/corrections/fix-reading';
import { RECIPE_EDITOR_ROLES } from '../../../lib/recipes/access';

// requireRole only decides where to redirect. Row-level security is what
// refuses the wrong role, and the database checks every value again.

const BAD_REQUEST = 'That did not look right. Reload the page and try again.';

/** Refresh every page, so the header badge, the lists, and the recipe agree. */
function refresh(): void {
  revalidatePath('/', 'layout');
}

/**
 * "Fix reading": correct a line field by field. The line, the flag, and the
 * correction record change together (`fix_ingredient_line`). The first reading
 * is rebuilt on the server. Nothing about it comes from the form.
 */
export async function fixReadingAction(
  _previous: FixFormState,
  formData: FormData,
): Promise<FixFormState> {
  await requireRole(RECIPE_EDITOR_ROLES);

  const values = readFixValues(formData);
  const lineId = parseLineId(formData);
  if (lineId === null) {
    return { status: 'error', message: BAD_REQUEST, fieldErrors: {}, values };
  }

  const parsed = parseFixForm(values);
  if (!parsed.ok) {
    return {
      status: 'error',
      message: 'Fix the highlighted fields and save again.',
      fieldErrors: parsed.errors,
      values,
    };
  }

  let canonicalId: string | null = null;
  if (parsed.data.ingredient !== '') {
    const found = await findIngredient(parsed.data.ingredient);
    if (!found.ok) return { status: 'error', message: found.message, fieldErrors: {}, values };
    if (found.value === null) {
      return {
        status: 'error',
        message: 'Fix the highlighted fields and save again.',
        fieldErrors: { ingredient: 'Choose an ingredient from the list, or clear this field.' },
        values,
      };
    }
    canonicalId = found.value.id;
  }

  const result = await fixLine(lineId, parsed.data, canonicalId);
  if (!result.ok) return { status: 'error', message: result.message, fieldErrors: {}, values };
  refresh();
  return { status: 'success', message: 'Saved. The line is fixed.' };
}

/**
 * "Report wrong reading": a person says an unflagged line is wrong. It records
 * the report and flags the line, so it appears in "To fix".
 */
export async function reportWrongAction(
  _previous: ReportState,
  formData: FormData,
): Promise<ReportState> {
  await requireRole(RECIPE_EDITOR_ROLES);
  const lineId = parseLineId(formData);
  if (lineId === null) return { status: 'error', message: BAD_REQUEST };

  const result = await reportWrongLine(lineId);
  if (!result.ok) return { status: 'error', message: result.message };
  refresh();
  return { status: 'reported' };
}
