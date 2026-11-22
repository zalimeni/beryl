import 'server-only';
import { fetchRecipeImage, readTypedUrl, type FetchDeps, type ImageFetchResult } from '@beryl/core';
import { createRecipesClient } from '../db';
import { defaultDeps } from '../import/node-deps';
import { prepareImage, type PreparedImage } from './prepare';
import { removeRecipeImages, uploadRecipeImage } from './storage';

export type AttachOutcome =
  { readonly ok: true; readonly path: string } | { readonly ok: false; readonly reason: string };

/** What attaching needs from outside, so tests can replace each part. */
export interface AttachDeps {
  fetchImage(url: string): Promise<ImageFetchResult>;
  prepare(bytes: Uint8Array): Promise<PreparedImage | null>;
  /** Store the files, and point the recipe at them. Returns the path, or null. */
  store(recipeId: string, image: PreparedImage): Promise<string | null>;
}

async function storeAndLink(recipeId: string, image: PreparedImage): Promise<string | null> {
  const supabase = await createRecipesClient();
  const path = await uploadRecipeImage(supabase, recipeId, image);
  if (path === null) return null;
  const { data, error } = await supabase
    .from('recipes')
    .update({ image_path: path })
    .eq('id', recipeId)
    .select('id');
  if (error || !data || data.length === 0) {
    console.error('recipe image link failed', { code: error?.code });
    await removeRecipeImages(supabase, recipeId);
    return null;
  }
  return path;
}

const realDeps = (fetchDeps: FetchDeps): AttachDeps => ({
  fetchImage: (url) => fetchRecipeImage(url, fetchDeps),
  prepare: prepareImage,
  store: storeAndLink,
});

/**
 * Fetch the picture a page showed for a recipe, and keep a copy. The address
 * came from an untrusted page, or from a form field a person could edit, so
 * it goes only through the guarded fetch: https, no private addresses, no
 * redirects to one, 5 MB at most, JPEG, PNG, or WebP by content. The picture
 * is then re-encoded and stored in the private bucket. The recipe is already
 * saved, so a failure only means no picture. Never throws, and the reason is
 * a short code, never the address.
 */
export async function attachRecipeImage(
  recipeId: string,
  sourceUrl: string,
  deps: AttachDeps = realDeps(defaultDeps),
): Promise<AttachOutcome> {
  try {
    const address = readTypedUrl(sourceUrl);
    if (address === '') return { ok: false, reason: 'no-address' };
    const fetched = await deps.fetchImage(address);
    if (!fetched.ok) return { ok: false, reason: fetched.failure.kind };
    const prepared = await deps.prepare(fetched.bytes);
    if (prepared === null) return { ok: false, reason: 'unreadable' };
    const path = await deps.store(recipeId, prepared);
    return path === null ? { ok: false, reason: 'store-failed' } : { ok: true, path };
  } catch {
    console.error('attach recipe image failed');
    return { ok: false, reason: 'error' };
  }
}
