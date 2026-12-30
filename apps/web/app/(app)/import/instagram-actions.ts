'use server';

import { revalidatePath } from 'next/cache';
import {
  addCaptionToOpenFailure,
  hasOpenImportFailure,
  recordAttentionItem,
} from '../../../lib/attention';
import { collectSaves } from '../../../lib/import-log/collect';
import { recordImport } from '../../../lib/import-log/record';
import { claimStep, reportProgress } from '../../../lib/import-log/progress-db';
import { STEP_BUSY, STEP_REFUSED } from '../../../lib/import-log/step-client';
import { saveRecipeSource } from '../../../lib/recipe-sources/save';
import { requireRole } from '../../../lib/auth/session';
import { parseRunRequest, runInstagramImport, type RunReport } from '../../../lib/instagram/run';
import { findSavedBySourceUrls } from '../../../lib/instagram/saved';
import { rereadInstagramTitles } from '../../../lib/instagram/retitle-db';
import { retitleResultText } from '../../../lib/instagram/retitle';
import { RECIPE_EDITOR_ROLES } from '../../../lib/recipes/access';
import { buildIndex } from '../../../lib/recipes/build-rows';
import { fetchRecipePage } from '@beryl/core';
import { defaultDeps } from '../../../lib/recipes/import/node-deps';
import { importRecipe } from '../../../lib/recipes/import/import-recipe';
import { attachRecipeImage } from '../../../lib/recipes/images/attach';
import { replaceRecipe, saveRecipe } from '../../../lib/recipes/mutations';
import { loadCatalog } from '../../../lib/recipes/queries';

// The browser reads the export and sends only the post links of the chosen
// collection, so the request stays small and the file never reaches the
// server. This action checks every link again, fetches each post through
// the URL import's guarded fetch, and saves recipes as not yet reviewed.
// Row-level security still decides who may write.

export type InstagramRunResponse =
  { ok: true; report: RunReport } | { ok: false; message: string; busy?: true };

/** Import the posts of one collection, from `start`. Never throws for a bad request. */
export async function importInstagramPostsAction(input: unknown): Promise<InstagramRunResponse> {
  await requireRole(RECIPE_EDITOR_ROLES);

  const request = parseRunRequest(input);
  if (request === null) {
    return { ok: false, message: 'Those post links were not valid, so nothing was read.' };
  }

  // A step goes on after its browser has gone, so a retry or "Carry on" waits.
  const step = request.runId === undefined ? null : await claimStep(request.runId, 'instagram');
  if (step?.state === 'busy') return STEP_BUSY;
  if (step?.state === 'refused') return STEP_REFUSED;

  const saves = collectSaves(
    (recipe: Parameters<typeof saveRecipe>[1], rows: Parameters<typeof saveRecipe>[2]) =>
      saveRecipe(null, recipe, rows, { reviewed: false }),
    replaceRecipe,
  );
  const log = () =>
    request.runId === undefined
      ? Promise.resolve()
      : recordImport({ id: request.runId, source: 'instagram' }, saves.collected);
  try {
    const report = await runInstagramImport(request, {
      findExisting: findSavedBySourceUrls,
      fetchPage: (url) => fetchRecipePage(url, defaultDeps),
      importLinked: (url) => importRecipe(url, defaultDeps),
      loadIndex: async () => buildIndex(await loadCatalog()),
      save: saves.save,
      replace: saves.replace,
      attachImage: (recipeId, imageUrl) =>
        attachRecipeImage(recipeId, imageUrl, undefined, { onlyIfNone: true }),
      hasOpenFailure: hasOpenImportFailure,
      addCaptionToOpenFailure,
      saveSource: saveRecipeSource,
      recordFailure: async (item) => {
        await recordAttentionItem(item);
      },
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      now: () => Date.now(),
    });
    await log();
    const reached = report.nextStart ?? report.total;
    if (request.runId !== undefined && reached > request.start) {
      await reportProgress(request.runId, {
        from: request.start,
        to: reached,
        saved: report.imported.length + report.replaced,
        toFix: report.needCheck,
        failed: report.failed.length,
      });
    }
    // Saved recipes, replaced recipes, and failed items change the To fix count.
    if (report.imported.length > 0 || report.replaced > 0 || report.failed.length > 0)
      revalidatePath('/', 'layout');
    return { ok: true, report };
  } catch {
    console.error('instagram import failed');
    await log();
    revalidatePath('/', 'layout');
    return {
      ok: false,
      message: 'Something went wrong on our side. Run the import again to carry on.',
    };
  } finally {
    await step?.end();
  }
}

export type RereadTitlesState =
  | { readonly status: 'idle' }
  | { readonly status: 'done'; readonly message: string }
  | { readonly status: 'error'; readonly message: string };

/**
 * Re-read the titles of saved Instagram recipes from their stored captions.
 * Only a recipe nobody has reviewed, whose title is still what the old reader
 * gave, changes. Admin or editor only. It does not mark a recipe reviewed.
 */
export async function rereadTitlesAction(): Promise<RereadTitlesState> {
  await requireRole(RECIPE_EDITOR_ROLES);
  try {
    const { changed, capped } = await rereadInstagramTitles();
    if (changed > 0) revalidatePath('/', 'layout');
    return { status: 'done', message: retitleResultText(changed, capped) };
  } catch {
    console.error('reread instagram titles failed');
    return {
      status: 'error',
      message: 'Something went wrong on our side, so some titles may not have changed. Try again.',
    };
  }
}
