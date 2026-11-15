// Read a Paprika export in the browser, one recipe at a time.
//
// Two shapes are read, and the type is found from the first bytes, not from
// the file name:
// - `.paprikarecipes`: a zip whose entries are `.paprikarecipe` files.
// - `.paprikarecipe`: one recipe, gzip on its own.
// Each `.paprikarecipe` is gzip-compressed JSON.
//
// The file is untrusted. Every step has a cap (see limits.ts), and only one
// entry is held in memory at a time. As soon as an entry's JSON is parsed,
// everything but the twelve fields this import reads is dropped. That
// includes the base64 photos.

import { exceedsDepth, pickPaprikaFields, type PaprikaFields } from '@beryl/core';
import { canInflate, inflate, PaprikaReadError, type Bound } from './bounded';
import { PAPRIKA_FILE_LIMITS, type PaprikaFileLimits } from './limits';
import type { ReadFailure } from './messages';
import { entryData, looksLikeGzip, looksLikeZip, readZipDirectory, type ZipEntry } from './zip';

/** One entry of the file: its fields, or why it could not be read. */
export type EntryResult =
  | { readonly ok: true; readonly position: number; readonly fields: PaprikaFields }
  | { readonly ok: false; readonly position: number; readonly failure: ReadFailure };

export interface PaprikaSource {
  /** How many recipes the file lists. */
  readonly total: number;
  /**
   * The recipes, in file order. An entry that cannot be read gives a failed
   * result and the walk goes on. A problem with the whole file, such as too
   * much data in all, throws `PaprikaReadError`.
   */
  entries(): AsyncGenerator<EntryResult>;
}

/** The ".paprikarecipe" entries of a zip. Folders, macOS metadata, and other files are skipped. */
export function recipeEntries(entries: readonly ZipEntry[]): ZipEntry[] {
  return entries.filter((entry) => {
    const name = entry.name.toLowerCase();
    if (!name.endsWith('.paprikarecipe')) return false;
    const base = name.slice(name.lastIndexOf('/') + 1);
    return !name.startsWith('__macosx/') && !base.startsWith('._');
  });
}

const textDecoder = new TextDecoder('utf-8', { fatal: true });

/** Parse one recipe's JSON bytes into the fields this import reads. */
function parseRecipe(bytes: Uint8Array, limits: PaprikaFileLimits): PaprikaFields {
  let text: string;
  try {
    text = textDecoder.decode(bytes);
  } catch {
    throw new PaprikaReadError('corrupt');
  }
  if (exceedsDepth(text, limits.jsonDepth)) throw new PaprikaReadError('too-deep');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new PaprikaReadError('corrupt');
  }
  const fields = pickPaprikaFields(parsed);
  if (fields === null) throw new PaprikaReadError('not-recipe');
  return fields;
}

function boundFor(inputBytes: number, limits: PaprikaFileLimits, tooLarge: ReadFailure): Bound {
  return {
    maxBytes: limits.entryJsonBytes,
    inputBytes,
    ratio: limits.ratio,
    graceBytes: limits.ratioGraceBytes,
    tooLarge,
  };
}

/** Unpack gzip bytes to JSON bytes, then read the recipe. */
async function readGzipRecipe(
  gzip: Uint8Array,
  limits: PaprikaFileLimits,
  budget: { remaining: number },
): Promise<PaprikaFields> {
  if (!looksLikeGzip(gzip)) throw new PaprikaReadError('not-recipe');
  const json = await inflate(gzip, 'gzip', boundFor(gzip.length, limits, 'entry-too-large'));
  budget.remaining -= json.length;
  if (budget.remaining < 0) throw new PaprikaReadError('total-too-large');
  return parseRecipe(json, limits);
}

async function* walkZip(
  file: Blob,
  entries: readonly ZipEntry[],
  limits: PaprikaFileLimits,
): AsyncGenerator<EntryResult> {
  const budget = { remaining: limits.totalJsonBytes };
  let position = 0;
  for (const entry of entries) {
    position += 1;
    try {
      if (entry.encrypted) throw new PaprikaReadError('encrypted');
      if (entry.method !== 0 && entry.method !== 8) throw new PaprikaReadError('unsupported');
      if (entry.compressedSize > limits.entryCompressedBytes) {
        throw new PaprikaReadError('entry-too-large');
      }
      const packed = await entryData(file, entry);
      const gzip =
        entry.method === 0
          ? new Uint8Array(await packed.arrayBuffer())
          : await inflate(
              packed,
              'deflate-raw',
              boundFor(entry.compressedSize, limits, 'entry-too-large'),
            );
      yield { ok: true, position, fields: await readGzipRecipe(gzip, limits, budget) };
    } catch (error) {
      if (!(error instanceof PaprikaReadError)) throw error;
      // The whole file is too much: stop. Anything else costs one entry.
      if (error.failure === 'total-too-large') throw error;
      yield { ok: false, position, failure: error.failure };
    }
  }
}

async function* walkSingle(file: Blob, limits: PaprikaFileLimits): AsyncGenerator<EntryResult> {
  try {
    const gzip = new Uint8Array(await file.arrayBuffer());
    yield {
      ok: true,
      position: 1,
      fields: await readGzipRecipe(gzip, limits, { remaining: limits.totalJsonBytes }),
    };
  } catch (error) {
    if (!(error instanceof PaprikaReadError)) throw error;
    yield { ok: false, position: 1, failure: error.failure };
  }
}

/**
 * Open a Paprika export. Checks the size, the type, and the zip directory,
 * and counts the recipes. Nothing is unpacked yet. Throws `PaprikaReadError`
 * when the file cannot be imported at all.
 */
export async function openPaprikaFile(
  file: Blob,
  limits: PaprikaFileLimits = PAPRIKA_FILE_LIMITS,
): Promise<PaprikaSource> {
  if (file.size > limits.fileBytes) throw new PaprikaReadError('file-too-large');
  if (file.size === 0) throw new PaprikaReadError('not-paprika');
  if (!canInflate()) throw new PaprikaReadError('browser');

  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());

  if (looksLikeGzip(head)) {
    if (file.size > limits.entryCompressedBytes) throw new PaprikaReadError('entry-too-large');
    return { total: 1, entries: () => walkSingle(file, limits) };
  }
  if (!looksLikeZip(head)) throw new PaprikaReadError('not-paprika');

  const recipes = recipeEntries(await readZipDirectory(file, limits));
  if (recipes.length === 0) throw new PaprikaReadError('no-recipes');
  if (recipes.length > limits.recipes) throw new PaprikaReadError('too-many-recipes');
  return { total: recipes.length, entries: () => walkZip(file, recipes, limits) };
}
