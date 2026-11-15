// Limits for reading a Paprika export in the browser. The file is untrusted,
// like a fetched web page, so every step has a cap. Pure. The numbers are in
// bytes unless the name says otherwise. They are documented in
// docs/recipes.md ("Import from Paprika").

const MIB = 1024 * 1024;

export interface PaprikaFileLimits {
  /** The whole file. It is read in slices, so it is never held in memory. */
  fileBytes: number;
  /** Recipes (`.paprikarecipe` entries). More than this is refused. */
  recipes: number;
  /** Every entry in the zip directory, recipes or not. */
  directoryRecords: number;
  /** The zip directory itself. */
  directoryBytes: number;
  /** One entry, as stored in the file. */
  entryCompressedBytes: number;
  /** One entry's JSON, after it is unpacked. */
  entryJsonBytes: number;
  /** All entries' JSON together, as they are unpacked one after another. */
  totalJsonBytes: number;
  /** Unpacked size may be at most this many times the packed size... */
  ratio: number;
  /** ...once the unpacked size is over this. Small entries are not checked. */
  ratioGraceBytes: number;
  /** Deepest bracket nesting a recipe's JSON may have. */
  jsonDepth: number;
}

export const PAPRIKA_FILE_LIMITS: PaprikaFileLimits = {
  fileBytes: 500 * MIB,
  recipes: 5000,
  directoryRecords: 10_000,
  directoryBytes: 16 * MIB,
  entryCompressedBytes: 25 * MIB,
  entryJsonBytes: 25 * MIB,
  totalJsonBytes: 1024 * MIB,
  ratio: 100,
  ratioGraceBytes: 1 * MIB,
  jsonDepth: 50,
};

/** Recipes sent to the server in one batch, at most. The server accepts a little more. */
export const BATCH_RECIPES = 15;
export const SERVER_BATCH_RECIPES_MAX = 20;
/**
 * Characters (UTF-16 units) in one batch, counted as JSON. Text can take up to
 * three bytes a character, and a server action body is limited to about one
 * megabyte, so this keeps a batch well under that.
 */
export const BATCH_CHARS = 200_000;
