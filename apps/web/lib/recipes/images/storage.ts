import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../supabase/database.types';
import { IMAGE_BUCKET, imagePaths, thumbPathOf } from './paths';
import type { PreparedImage } from './prepare';
import { keepUrl, keptUrl, SIGNED_URL_SECONDS } from './signed-url-cache';

export { SIGNED_URL_SECONDS };

// Storage calls for recipe pictures. Each takes the signed-in user's client,
// so the policies on storage.objects decide who may read, add, or delete.

type Client = SupabaseClient<Database>;

// Files never change under their name, so the browser may keep them.
const CACHE_SECONDS = '31536000';

type StorageFailure = { message: string; statusCode?: string | number } | null;

/** A second upload of the same name is fine: the name holds the content hash. */
function isAlreadyThere(error: StorageFailure): boolean {
  if (error === null) return false;
  return String(error.statusCode) === '409' || /already exists/i.test(error.message);
}

/** 'created' for a file this call stored, 'present' for one that was already there, null on failure. */
async function put(
  supabase: Client,
  path: string,
  body: Buffer,
): Promise<'created' | 'present' | null> {
  const { error } = await supabase.storage.from(IMAGE_BUCKET).upload(path, body, {
    contentType: 'image/webp',
    upsert: false,
    cacheControl: CACHE_SECONDS,
  });
  if (!error) return 'created';
  if (isAlreadyThere(error)) return 'present';
  console.error('recipe image upload failed');
  return null;
}

export interface UploadedImage {
  /** The page-size path. */
  path: string;
  /** The files this call stored. A file that was already there is not listed. */
  created: string[];
}

/**
 * Store the page-size file and the thumbnail. A file that is already there
 * (the name holds the content hash) is left alone and not listed as created,
 * so a caller that cleans up never deletes it. When a file fails, only the
 * files this call created are removed. Returns null on failure.
 */
export async function uploadRecipeImageDetailed(
  supabase: Client,
  recipeId: string,
  image: PreparedImage,
): Promise<UploadedImage | null> {
  const paths = imagePaths(recipeId, image.hash);
  const created: string[] = [];
  let ok = true;
  for (const [path, body] of [
    [paths.main, image.main],
    [paths.thumb, image.thumb],
  ] as const) {
    const outcome = await put(supabase, path, body);
    if (outcome === null) {
      ok = false;
      break;
    }
    if (outcome === 'created') created.push(path);
  }
  if (!ok) {
    if (created.length > 0) await supabase.storage.from(IMAGE_BUCKET).remove(created);
    return null;
  }
  return { path: paths.main, created };
}

/** Store the page-size file and the thumbnail. Returns the page-size path, or null. */
export async function uploadRecipeImage(
  supabase: Client,
  recipeId: string,
  image: PreparedImage,
): Promise<string | null> {
  return (await uploadRecipeImageDetailed(supabase, recipeId, image))?.path ?? null;
}

/**
 * Delete every file in a recipe's folder: the picture, its thumbnail, and
 * any older file. Returns false when a call failed. The caller keeps going,
 * because a leftover file is private and costs a little space.
 */
export async function removeRecipeImages(supabase: Client, recipeId: string): Promise<boolean> {
  const bucket = supabase.storage.from(IMAGE_BUCKET);
  const { data, error } = await bucket.list(recipeId, { limit: 100 });
  if (error) {
    console.error('recipe image list failed');
    return false;
  }
  if (data.length === 0) return true;
  const removed = await bucket.remove(data.map((file) => `${recipeId}/${file.name}`));
  if (removed.error) {
    console.error('recipe image remove failed');
    return false;
  }
  return true;
}

/**
 * Delete the files in a recipe's folder except the named ones (paths like
 * `<recipe id>/<hash>.webp`). Used after a picture is replaced, so the old
 * picture and its thumbnail go but the new ones stay. Returns false when a
 * call failed. A leftover file is private and costs a little space.
 */
export async function removeRecipeImagesExcept(
  supabase: Client,
  recipeId: string,
  keep: readonly string[],
): Promise<boolean> {
  const bucket = supabase.storage.from(IMAGE_BUCKET);
  const { data, error } = await bucket.list(recipeId, { limit: 100 });
  if (error) {
    console.error('recipe image list failed');
    return false;
  }
  const kept = new Set(keep);
  const doomed = data.map((file) => `${recipeId}/${file.name}`).filter((path) => !kept.has(path));
  if (doomed.length === 0) return true;
  const removed = await bucket.remove(doomed);
  if (removed.error) {
    console.error('recipe image remove failed');
    return false;
  }
  return true;
}

export type ImageVariant = 'thumb' | 'main';

/**
 * Short-lived signed addresses for recipe pictures, by recipe id. A recipe
 * with no picture, or one that cannot be signed, is left out, so the page
 * falls back to the letter or to nothing. Never throws. An address is signed
 * once and handed out for a while (see `signed-url-cache.ts`).
 */
export async function signRecipeImages(
  supabase: Client,
  recipes: ReadonlyArray<{ id: string; image_path: string | null }>,
  variant: ImageVariant,
): Promise<Map<string, string>> {
  const byPath = new Map<string, string>();
  for (const { id, image_path } of recipes) {
    if (image_path === null) continue;
    byPath.set(variant === 'thumb' ? (thumbPathOf(image_path) ?? image_path) : image_path, id);
  }
  const urls = new Map<string, string>();
  const now = Date.now();
  const unsigned: string[] = [];
  for (const [path, id] of byPath) {
    const url = keptUrl(path, now);
    if (url === null) unsigned.push(path);
    else urls.set(id, url);
  }
  if (unsigned.length === 0) return urls;
  try {
    const { data, error } = await supabase.storage
      .from(IMAGE_BUCKET)
      .createSignedUrls(unsigned, SIGNED_URL_SECONDS);
    if (error) {
      console.error('recipe image signing failed');
      return urls;
    }
    for (const entry of data) {
      if (entry.path === null || !entry.signedUrl || entry.error) continue;
      const id = byPath.get(entry.path);
      if (id === undefined) continue;
      urls.set(id, entry.signedUrl);
      keepUrl(entry.path, entry.signedUrl, now);
    }
  } catch {
    console.error('recipe image signing threw');
  }
  return urls;
}
