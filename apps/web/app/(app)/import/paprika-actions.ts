'use server';

import { revalidatePath } from 'next/cache';
import { recordAttentionItem } from '../../../lib/attention';
import { requireRole } from '../../../lib/auth/session';
import { RECIPE_EDITOR_ROLES } from '../../../lib/recipes/access';
import { buildIndex } from '../../../lib/recipes/build-rows';
import { replaceRecipe, saveRecipe } from '../../../lib/recipes/mutations';
import { attachRecipeImageBytes } from '../../../lib/recipes/images/attach';
import { isUuid, loadCatalog } from '../../../lib/recipes/queries';
import { importPaprikaBatch } from '../../../lib/paprika/import-batch';
import { parsePaprikaBatch } from '../../../lib/paprika/schema';
import { findSavedRecipes } from '../../../lib/paprika/saved';
import type { BatchResponse } from '../../../lib/paprika/run';

// The browser reads the file and sends small batches. This action does not
// trust them: it checks every field, maps each recipe again, applies the
// editor's own rules, and replaces saved recipes that were not edited. An
// edited one is only replaced when the person chose it in the review step.
// Row-level security still decides who may write.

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
      replace: (id, recipe, rows) => replaceRecipe(id, recipe, rows),
      recordFailure: async (item) => {
        await recordAttentionItem(item);
      },
    });
    // Saved recipes and failed items change the count on the Import tab,
    // which sits in the shared layout.
    if (result.imported > 0 || result.replaced > 0 || result.failed > 0) {
      revalidatePath('/', 'layout');
    }
    return { ok: true, result };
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

/** The most a photo upload may hold, as sent. The browser makes larger ones smaller first. */
const PHOTO_MAX_BYTES = 1_000_000;

/**
 * Store one photo from a Paprika export on a saved recipe, as a step of its
 * own after the batch. The bytes are untrusted: they are checked by content,
 * re-encoded, and stored only when the recipe has no picture yet.
 */
export async function addPaprikaPhotoAction(formData: FormData): Promise<{ added: boolean }> {
  await requireRole(RECIPE_EDITOR_ROLES);
  const id = formData.get('recipeId');
  const photo = formData.get('photo');
  if (typeof id !== 'string' || !isUuid(id)) return { added: false };
  if (!(photo instanceof Blob) || photo.size === 0 || photo.size > PHOTO_MAX_BYTES) {
    return { added: false };
  }
  const result = await attachRecipeImageBytes(id, new Uint8Array(await photo.arrayBuffer()));
  return { added: result.ok };
}
