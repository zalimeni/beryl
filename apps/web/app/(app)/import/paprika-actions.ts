'use server';

import { revalidatePath } from 'next/cache';
import { recordAttentionItem } from '../../../lib/attention';
import { requireRole } from '../../../lib/auth/session';
import { RECIPE_EDITOR_ROLES } from '../../../lib/recipes/access';
import { buildIndex } from '../../../lib/recipes/build-rows';
import { saveRecipe } from '../../../lib/recipes/mutations';
import { loadCatalog } from '../../../lib/recipes/queries';
import { importPaprikaBatch } from '../../../lib/paprika/import-batch';
import { parsePaprikaBatch } from '../../../lib/paprika/schema';
import { findSavedRecipes } from '../../../lib/paprika/saved';
import type { BatchResponse } from '../../../lib/paprika/run';

// The browser reads the file and sends small batches. This action does not
// trust them: it checks every field, maps each recipe again, applies the
// editor's own rules, and skips recipes that are already saved. Row-level
// security still decides who may write.

/** Import one batch of recipes from a Paprika export. Never throws for a bad batch. */
export async function importPaprikaBatchAction(input: unknown): Promise<BatchResponse> {
  await requireRole(RECIPE_EDITOR_ROLES);

  const batch = parsePaprikaBatch(input);
  if (batch === null)
    return { ok: false, message: 'That batch was not valid, so it was not imported.' };

  try {
    const result = await importPaprikaBatch(batch, {
      findSaved: findSavedRecipes,
      loadIndex: async () => buildIndex(await loadCatalog()),
      save: (recipe, rows) => saveRecipe(null, recipe, rows, { reviewed: false }),
      recordFailure: async (item) => {
        await recordAttentionItem(item);
      },
    });
    // Saved recipes and failed items change the count on the Import tab,
    // which sits in the shared layout.
    if (result.imported > 0 || result.failed > 0) revalidatePath('/', 'layout');
    const { imported, skipped, failed, needCheck, withWarnings } = result;
    return { ok: true, result: { imported, skipped, failed, needCheck, withWarnings } };
  } catch {
    // Nothing was saved before the failing step, or what was saved is kept.
    console.error('paprika batch failed');
    // Part of the batch may have been saved. Keep the tab count right.
    revalidatePath('/', 'layout');
    return {
      ok: false,
      message: 'Something went wrong on our side. Run the import again to carry on.',
    };
  }
}
