import 'server-only';
import { hostLabel, recordImport } from '../../import-log/record';
import { saveRecipeSource } from '../../recipe-sources/save';
import { buildIndex } from '../build-rows';
import { attachRecipeImage } from '../images/attach';
import { replaceRecipe } from '../mutations';
import { loadCatalog } from '../queries';
import { findExistingBySourceUrl } from './duplicates';
import { importRecipe } from './import-recipe';
import { replaceFromPage, type ReplaceFromPageResult } from './replace-from-page';

/**
 * Replace a saved recipe with a fresh read of the page it came from, then
 * store the page as its source and log the replace when it wrote something.
 * The person chose Replace, so an edited recipe is replaced too. Server only.
 */
export async function replaceSavedFromPage(
  url: string,
  recipeId: string,
): Promise<ReplaceFromPageResult> {
  let wrote = false;
  const result = await replaceFromPage(url, recipeId, {
    readPage: (address) => importRecipe(address),
    findExisting: findExistingBySourceUrl,
    loadIndex: async () => buildIndex(await loadCatalog()),
    replace: async (id, input, rows) => {
      const replaced = await replaceRecipe(id, input, rows);
      // A replace that wrote nothing changed no recipe, so the log skips it.
      wrote = replaced.ok && replaced.unchanged !== true;
      return replaced;
    },
    attachPicture: async (id, imageUrl) => {
      const attached = await attachRecipeImage(id, imageUrl, undefined, { onlyIfNone: true });
      if (!attached.ok) console.error('recipe image not kept', { reason: attached.reason });
    },
  });
  if (!result.ok) return result;
  await saveRecipeSource(result.id, { kind: 'link', url, content: result.source });
  if (wrote) {
    await recordImport(
      { id: crypto.randomUUID(), source: 'link', label: hostLabel(url) },
      { created: [], replaced: [result.id] },
    );
  }
  return result;
}
