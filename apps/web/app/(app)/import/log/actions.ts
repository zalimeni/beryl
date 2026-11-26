'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireRole } from '../../../../lib/auth/session';
import { isRunId, uniqueIds } from '../../../../lib/import-log/ids';
import { undoRun } from '../../../../lib/import-log/undo';
import { RECIPE_EDITOR_ROLES } from '../../../../lib/recipes/access';

// requireRole is a convenience here. The database function checks the role
// again (admin or editor) and does everything in one transaction.

/**
 * Undo one import run. The confirm step on the log page posts the run and the
 * changed recipes the person ticked. Each tick is checked as an id; the
 * database ignores any id the run did not create. The result goes back to the
 * log page as numbers in the address.
 */
export async function undoImportAction(formData: FormData): Promise<void> {
  await requireRole(RECIPE_EDITOR_ROLES);
  const run = formData.get('run');
  if (!isRunId(run)) redirect('/import/log');
  const include = uniqueIds(formData.getAll('include'));

  const result = await undoRun(run, include);
  // Recipes and To fix items are gone, which changes the count on the Import tab.
  revalidatePath('/', 'layout');
  if (!result.ok) redirect(`/import/log?run=${run}&failed=1`);
  const { removed, kept, ingredientsRemoved } = result.value;
  redirect(`/import/log?undone=${removed}.${kept}.${ingredientsRemoved}`);
}
