import 'server-only';
import {
  fetchRecipeImage,
  MAX_IMAGE_BYTES,
  readTypedUrl,
  sniffImageType,
  type FetchDeps,
  type ImageFetchResult,
} from '@beryl/core';
import { createRecipesClient } from '../db';
import { defaultDeps } from '../import/node-deps';
import { prepareImage, type PreparedImage } from './prepare';
import { IMAGE_BUCKET, thumbPathOf } from './paths';
import { removeRecipeImages, uploadRecipeImageDetailed } from './storage';

export type AttachOutcome =
  { readonly ok: true; readonly path: string } | { readonly ok: false; readonly reason: string };

/** What attaching needs from outside, so tests can replace each part. */
export interface AttachDeps {
  fetchImage(url: string): Promise<ImageFetchResult>;
  prepare(bytes: Uint8Array): Promise<PreparedImage | null>;
  /** Store the files, and point the recipe at them. Returns the path, or null. */
  store(
    recipeId: string,
    image: PreparedImage,
    options?: { onlyIfNone?: boolean },
  ): Promise<string | null>;
  /** True when the recipe has no picture yet. Only asked for `onlyIfNone`. */
  hasNoPicture?(recipeId: string): Promise<boolean>;
}

export interface AttachOptions {
  /**
   * Add the picture only when the recipe has none. A re-import uses this, so
   * a picture the recipe already has is never replaced or deleted.
   */
  onlyIfNone?: boolean;
}

async function recipeHasNoPicture(recipeId: string): Promise<boolean> {
  const supabase = await createRecipesClient();
  const { data, error } = await supabase
    .from('recipes')
    .select('image_path')
    .eq('id', recipeId)
    .maybeSingle();
  return !error && data !== null && data.image_path === null;
}

type Client = Awaited<ReturnType<typeof createRecipesClient>>;

/**
 * Store a prepared picture and point the recipe at it. With `onlyIfNone` the
 * link is made only while `image_path` is empty. If linking fails, the
 * cleanup never removes a file the recipe's current `image_path` points to,
 * or one that the upload found already present: only files this call created.
 */
export async function storeAndLinkWith(
  supabase: Client,
  recipeId: string,
  image: PreparedImage,
  options: { onlyIfNone?: boolean } = {},
): Promise<string | null> {
  const uploaded = await uploadRecipeImageDetailed(supabase, recipeId, image);
  if (uploaded === null) return null;
  let update = supabase.from('recipes').update({ image_path: uploaded.path }).eq('id', recipeId);
  if (options.onlyIfNone) update = update.is('image_path', null);
  const { data, error } = await update.select('id');
  if (error || !data || data.length === 0) {
    console.error('recipe image link failed', { code: error?.code });
    if (options.onlyIfNone) {
      await removeCreated(supabase, recipeId, uploaded.created);
    } else {
      await removeRecipeImages(supabase, recipeId);
    }
    return null;
  }
  return uploaded.path;
}

async function removeCreated(
  supabase: Client,
  recipeId: string,
  created: readonly string[],
): Promise<void> {
  if (created.length === 0) return;
  const current = await supabase
    .from('recipes')
    .select('image_path')
    .eq('id', recipeId)
    .maybeSingle();
  // If the current picture cannot be read, leave the files: they are private.
  if (current.error) return;
  const keep = new Set<string>();
  const path = current.data?.image_path ?? null;
  if (path !== null) {
    keep.add(path);
    const thumb = thumbPathOf(path);
    if (thumb !== null) keep.add(thumb);
  }
  const doomed = created.filter((file) => !keep.has(file));
  if (doomed.length > 0) await supabase.storage.from(IMAGE_BUCKET).remove(doomed);
}

async function storeAndLink(
  recipeId: string,
  image: PreparedImage,
  options: { onlyIfNone?: boolean } = {},
): Promise<string | null> {
  return storeAndLinkWith(await createRecipesClient(), recipeId, image, options);
}

const realDeps = (fetchDeps: FetchDeps): AttachDeps => ({
  fetchImage: (url) => fetchRecipeImage(url, fetchDeps),
  prepare: prepareImage,
  store: storeAndLink,
  hasNoPicture: recipeHasNoPicture,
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
  options: AttachOptions = {},
): Promise<AttachOutcome> {
  try {
    const address = readTypedUrl(sourceUrl);
    if (address === '') return { ok: false, reason: 'no-address' };
    if (options.onlyIfNone && deps.hasNoPicture && !(await deps.hasNoPicture(recipeId))) {
      return { ok: false, reason: 'has-picture' };
    }
    const fetched = await deps.fetchImage(address);
    if (!fetched.ok) return { ok: false, reason: fetched.failure.kind };
    const prepared = await deps.prepare(fetched.bytes);
    if (prepared === null) return { ok: false, reason: 'unreadable' };
    const path = await deps.store(recipeId, prepared, options);
    return path === null ? { ok: false, reason: 'store-failed' } : { ok: true, path };
  } catch {
    console.error('attach recipe image failed');
    return { ok: false, reason: 'error' };
  }
}

/**
 * Keep a picture that came as bytes, such as one from a Paprika export, for a
 * recipe that has none. The bytes were read in the browser, so they are
 * untrusted: they are checked by content (JPEG, PNG, or WebP, 5 MB at most),
 * then re-encoded like any other picture. A recipe that already has a picture
 * is left alone. Never throws, and the reason is a short code.
 */
export async function attachRecipeImageBytes(
  recipeId: string,
  bytes: Uint8Array,
  deps: Pick<AttachDeps, 'prepare' | 'store' | 'hasNoPicture'> = realDeps(defaultDeps),
): Promise<AttachOutcome> {
  try {
    if (bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES) return { ok: false, reason: 'size' };
    if (sniffImageType(bytes) === null) return { ok: false, reason: 'unreadable' };
    if (deps.hasNoPicture && !(await deps.hasNoPicture(recipeId))) {
      return { ok: false, reason: 'has-picture' };
    }
    const prepared = await deps.prepare(bytes);
    if (prepared === null) return { ok: false, reason: 'unreadable' };
    const path = await deps.store(recipeId, prepared, { onlyIfNone: true });
    return path === null ? { ok: false, reason: 'store-failed' } : { ok: true, path };
  } catch {
    console.error('attach recipe image bytes failed');
    return { ok: false, reason: 'error' };
  }
}
