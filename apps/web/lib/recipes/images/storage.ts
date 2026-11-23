import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../supabase/database.types';
import { IMAGE_BUCKET, imagePaths, thumbPathOf } from './paths';
import type { PreparedImage } from './prepare';

// Storage calls for recipe pictures. Each takes the signed-in user's client,
// so the policies on storage.objects decide who may read, add, or delete.

type Client = SupabaseClient<Database>;

/** How long a signed address works, in seconds. Made again on every page load. */
export const SIGNED_URL_SECONDS = 3600;

// Files never change under their name, so the browser may keep them.
const CACHE_SECONDS = '31536000';

type StorageFailure = { message: string; statusCode?: string | number } | null;

/** A second upload of the same name is fine: the name holds the content hash. */
function isAlreadyThere(error: StorageFailure): boolean {
  if (error === null) return false;
  return String(error.statusCode) === '409' || /already exists/i.test(error.message);
}

async function put(supabase: Client, path: string, body: Buffer): Promise<boolean> {
  const { error } = await supabase.storage.from(IMAGE_BUCKET).upload(path, body, {
    contentType: 'image/webp',
    upsert: false,
    cacheControl: CACHE_SECONDS,
  });
  if (error && !isAlreadyThere(error)) {
    console.error('recipe image upload failed');
    return false;
  }
  return true;
}

/** Store the page-size file and the thumbnail. Returns the page-size path, or null. */
export async function uploadRecipeImage(
  supabase: Client,
  recipeId: string,
  image: PreparedImage,
): Promise<string | null> {
  const paths = imagePaths(recipeId, image.hash);
  const stored =
    (await put(supabase, paths.main, image.main)) &&
    (await put(supabase, paths.thumb, image.thumb));
  if (!stored) {
    await supabase.storage.from(IMAGE_BUCKET).remove([paths.main, paths.thumb]);
    return null;
  }
  return paths.main;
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

export type ImageVariant = 'thumb' | 'main';

/**
 * Short-lived signed addresses for recipe pictures, by recipe id. A recipe
 * with no picture, or one that cannot be signed, is left out, so the page
 * falls back to the letter or to nothing. Never throws.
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
  if (byPath.size === 0) return urls;
  try {
    const { data, error } = await supabase.storage
      .from(IMAGE_BUCKET)
      .createSignedUrls([...byPath.keys()], SIGNED_URL_SECONDS);
    if (error) {
      console.error('recipe image signing failed');
      return urls;
    }
    for (const entry of data) {
      const id = entry.path === null ? undefined : byPath.get(entry.path);
      if (id !== undefined && entry.signedUrl && !entry.error) urls.set(id, entry.signedUrl);
    }
  } catch {
    console.error('recipe image signing threw');
  }
  return urls;
}
