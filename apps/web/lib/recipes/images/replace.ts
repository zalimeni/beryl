import 'server-only';
import {
  fetchRecipeImage,
  fetchRecipePage,
  findRecipeImageUrl,
  readTypedUrl,
  sniffImageType,
  type FetchDeps,
  type ImageFetchResult,
} from '@beryl/core';
import { createRecipesClient } from '../db';
import { defaultDeps } from '../import/node-deps';
import { prepareImage, type PreparedImage } from './prepare';
import { IMAGE_BUCKET, imagePaths, MAX_UPLOAD_BYTES, thumbPathOf } from './paths';
import { removeRecipeImages, removeRecipeImagesExcept, uploadRecipeImageDetailed } from './storage';

// Change or remove the picture of a recipe that already exists. Everything
// uses the signed-in member's client, so the storage and table policies decide
// who may do it. The fetch goes through the same guarded fetch as the import.

type Client = Awaited<ReturnType<typeof createRecipesClient>>;

export type ChangeOutcome =
  | { readonly ok: true; readonly path: string | null }
  | { readonly ok: false; readonly reason: PictureFailure };

/** Why a picture was not changed. Short codes: never an address. */
export type PictureFailure =
  | 'no-recipe'
  | 'no-link'
  | 'has-picture'
  | 'page'
  | 'no-picture-on-page'
  | 'picture'
  | 'unreadable'
  | 'size'
  | 'store-failed'
  | 'error';

/** Plain words for each reason, for the edit page. */
export const PICTURE_FAILURE_MESSAGES: Record<PictureFailure, string> = {
  'no-recipe': 'That recipe was not found.',
  'no-link': 'This recipe has no web link to fetch a picture from.',
  'has-picture': 'This recipe already has a picture.',
  page: 'Could not read the recipe page. Check the link, or try again later.',
  'no-picture-on-page': 'The page does not show a picture we can use.',
  picture: 'Could not fetch the picture from the page.',
  unreadable: 'That file is not a JPEG, PNG, or WebP picture we can read.',
  size: 'That picture is too big. The most is 2 MB.',
  'store-failed': 'Could not keep the picture. Try again.',
  error: 'Something went wrong. Try again.',
};

async function readCurrent(
  supabase: Client,
  recipeId: string,
): Promise<{ imagePath: string | null; sourceUrl: string | null } | null> {
  const { data, error } = await supabase
    .from('recipes')
    .select('image_path, source_url')
    .eq('id', recipeId)
    .maybeSingle();
  if (error || !data) return null;
  return { imagePath: data.image_path, sourceUrl: data.source_url };
}

/** The files a path stands for: the page-size file and its thumbnail. */
function filesOf(path: string | null): string[] {
  if (path === null) return [];
  const thumb = thumbPathOf(path);
  return thumb === null ? [path] : [path, thumb];
}

/**
 * Point the recipe at a new picture and delete the old files. The new files
 * are stored first and the row is changed second, so a failure at any step
 * leaves the old picture showing. If the row cannot be changed, the files
 * this call created are removed, but never the ones the row points to.
 */
export async function replaceRecipePicture(
  supabase: Client,
  recipeId: string,
  image: PreparedImage,
  options: { onlyIfNone?: boolean } = {},
): Promise<ChangeOutcome> {
  const current = await readCurrent(supabase, recipeId);
  if (current === null) return { ok: false, reason: 'no-recipe' };
  if (options.onlyIfNone && current.imagePath !== null) return { ok: false, reason: 'has-picture' };
  const uploaded = await uploadRecipeImageDetailed(supabase, recipeId, image);
  if (uploaded === null) return { ok: false, reason: 'store-failed' };
  let update = supabase.from('recipes').update({ image_path: uploaded.path }).eq('id', recipeId);
  // With onlyIfNone a picture added meanwhile makes the update match no row.
  if (options.onlyIfNone) update = update.is('image_path', null);
  const { data, error } = await update.select('id');
  if (error || !data || data.length === 0) {
    if (error) console.error('recipe image link failed', { code: error.code });
    // Never remove a file the row points to now, only files this call created.
    const now = await readCurrent(supabase, recipeId);
    const keep = new Set(filesOf(now?.imagePath ?? current.imagePath));
    const doomed = uploaded.created.filter((file) => !keep.has(file));
    if (doomed.length > 0) await supabase.storage.from(IMAGE_BUCKET).remove(doomed);
    return { ok: false, reason: error ? 'store-failed' : 'has-picture' };
  }
  // The old picture and anything older go, except the files the row points to
  // after our change: a second change may have landed in between. A failure
  // here only leaves a private file.
  const { main, thumb } = imagePaths(recipeId, image.hash);
  const after = await readCurrent(supabase, recipeId);
  await removeRecipeImagesExcept(supabase, recipeId, [
    main,
    thumb,
    ...filesOf(after?.imagePath ?? null),
  ]);
  return { ok: true, path: uploaded.path };
}

/**
 * Remove the recipe's picture. The row is cleared first, so the picture is
 * gone from the pages even if a file cannot be deleted. Idempotent.
 */
export async function removeRecipePicture(
  supabase: Client,
  recipeId: string,
): Promise<ChangeOutcome> {
  const { data, error } = await supabase
    .from('recipes')
    .update({ image_path: null })
    .eq('id', recipeId)
    .select('id');
  if (error || !data || data.length === 0) {
    if (error) console.error('recipe image clear failed', { code: error.code });
    return { ok: false, reason: data && data.length === 0 ? 'no-recipe' : 'store-failed' };
  }
  await removeRecipeImages(supabase, recipeId);
  return { ok: true, path: null };
}

/** What a fetch from the recipe's link needs from outside. */
export interface LinkDeps {
  fetchDeps: FetchDeps;
  fetchImage?: (url: string, deps: FetchDeps) => Promise<ImageFetchResult>;
  prepare?: (bytes: Uint8Array) => Promise<PreparedImage | null>;
}

/**
 * Fetch the picture from the page a recipe came from, and replace the
 * recipe's picture with it. The page and then the picture go through the
 * guarded fetch (https only, no private addresses, hand-followed redirects,
 * size and time limits, JPEG, PNG, or WebP by content), the same as the
 * import. The picture is re-encoded before it is stored. Never throws.
 */
export async function fetchPictureFromLink(
  supabase: Client,
  recipeId: string,
  deps: LinkDeps = { fetchDeps: defaultDeps },
  options: { onlyIfNone?: boolean } = {},
): Promise<ChangeOutcome> {
  try {
    const current = await readCurrent(supabase, recipeId);
    if (current === null) return { ok: false, reason: 'no-recipe' };
    if (options.onlyIfNone && current.imagePath !== null)
      return { ok: false, reason: 'has-picture' };
    const link = readTypedUrl(current.sourceUrl);
    if (!/^https?:\/\//i.test(link)) return { ok: false, reason: 'no-link' };
    const page = await fetchRecipePage(link, deps.fetchDeps);
    if (!page.ok) return { ok: false, reason: 'page' };
    const address = findRecipeImageUrl(page.html, page.finalUrl);
    if (address === null) return { ok: false, reason: 'no-picture-on-page' };
    const fetched = await (deps.fetchImage ?? fetchRecipeImage)(address, deps.fetchDeps);
    if (!fetched.ok) return { ok: false, reason: 'picture' };
    const prepared = await (deps.prepare ?? prepareImage)(fetched.bytes);
    if (prepared === null) return { ok: false, reason: 'unreadable' };
    return await replaceRecipePicture(supabase, recipeId, prepared, options);
  } catch {
    console.error('fetch picture from link failed');
    return { ok: false, reason: 'error' };
  }
}

/**
 * Keep a picture a person sent from their phone. The bytes are untrusted:
 * the size is capped (2 MB), the type is read from the content (JPEG, PNG, or WebP,
 * whatever the file name or declared type says), and the picture is
 * re-encoded, which drops EXIF and GPS data. Never throws.
 */
export async function uploadPictureBytes(
  supabase: Client,
  recipeId: string,
  bytes: Uint8Array,
  prepare: (bytes: Uint8Array) => Promise<PreparedImage | null> = prepareImage,
): Promise<ChangeOutcome> {
  try {
    if (bytes.length === 0 || bytes.length > MAX_UPLOAD_BYTES) return { ok: false, reason: 'size' };
    if (sniffImageType(bytes) === null) return { ok: false, reason: 'unreadable' };
    const prepared = await prepare(bytes);
    if (prepared === null) return { ok: false, reason: 'unreadable' };
    return await replaceRecipePicture(supabase, recipeId, prepared);
  } catch {
    console.error('upload recipe picture failed');
    return { ok: false, reason: 'error' };
  }
}
