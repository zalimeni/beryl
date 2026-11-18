// Read an Instagram export in the browser: the `.zip` from "Download your
// information" (JSON format), or the `saved_collections.json` file from
// inside it. Only that one file is unpacked. The rest of the zip, photos
// included, is never read, so the file never goes to the server.
//
// It reuses the Paprika zip reader (no dependency, sliced reads) and its
// bounded inflate, which stops as soon as the output passes the cap.

import {
  exceedsDepth,
  isSavedCollectionsEntry,
  readInstagramExport,
  type InstagramCollection,
} from '@beryl/core';
import { canInflate, inflate, PaprikaReadError } from '../paprika/bounded';
import { PAPRIKA_FILE_LIMITS, type PaprikaFileLimits } from '../paprika/limits';
import type { ReadFailure } from '../paprika/messages';
import { entryData, looksLikeZip, readZipDirectory } from '../paprika/zip';

const MIB = 1024 * 1024;

export const INSTAGRAM_FILE_LIMITS = {
  /** The whole file. It is read in slices, so a large export is not held in memory. */
  fileBytes: 4096 * MIB - 1,
  /** Entries in the zip directory. */
  directoryRecords: 65_534,
  /** The zip directory itself. */
  directoryBytes: 16 * MIB,
  /** The collections file, packed. */
  entryCompressedBytes: 20 * MIB,
  /** The collections file, unpacked. */
  jsonBytes: 20 * MIB,
  /** Unpacked size may be at most this many times the packed size, past 1 MiB. */
  ratio: 200,
  ratioGraceBytes: 1 * MIB,
  jsonDepth: 50,
} as const;

export type ExportFailure =
  | 'not-export'
  | 'file-too-large'
  | 'no-collections-file'
  | 'saved-posts-only'
  | 'corrupt'
  | 'unsupported'
  | 'encrypted'
  | 'too-large'
  | 'ratio'
  | 'too-deep'
  | 'browser';

export type ExportRead =
  { ok: true; collections: InstagramCollection[] } | { ok: false; failure: ExportFailure };

class ExportError extends Error {
  constructor(readonly failure: ExportFailure) {
    super(`instagram export read failed: ${failure}`);
  }
}

/** The zip reader's own failures, in this import's terms. */
function fromZipFailure(failure: ReadFailure): ExportFailure {
  switch (failure) {
    case 'encrypted':
    case 'ratio':
    case 'too-deep':
    case 'browser':
    case 'corrupt':
    case 'unsupported':
      return failure;
    case 'not-paprika':
      return 'not-export';
    case 'too-many-recipes':
      return 'unsupported';
    default:
      return 'too-large';
  }
}

const zipLimits: PaprikaFileLimits = {
  ...PAPRIKA_FILE_LIMITS,
  fileBytes: INSTAGRAM_FILE_LIMITS.fileBytes,
  directoryRecords: INSTAGRAM_FILE_LIMITS.directoryRecords,
  directoryBytes: INSTAGRAM_FILE_LIMITS.directoryBytes,
};

function parseJson(bytes: Uint8Array): InstagramCollection[] {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new ExportError('not-export');
  }
  if (exceedsDepth(text, INSTAGRAM_FILE_LIMITS.jsonDepth)) throw new ExportError('too-deep');
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ExportError('not-export');
  }
  const read = readInstagramExport(json);
  if (read.kind === 'saved-posts-only') throw new ExportError('saved-posts-only');
  if (read.kind === 'unknown') throw new ExportError('not-export');
  return read.collections;
}

async function readFromZip(file: Blob): Promise<Uint8Array> {
  const entries = await readZipDirectory(file, zipLimits);
  const entry = entries.find((candidate) => isSavedCollectionsEntry(candidate.name));
  if (entry === undefined) {
    const hasSavedPosts = entries.some((e) => e.name.toLowerCase().endsWith('saved_posts.json'));
    throw new ExportError(hasSavedPosts ? 'saved-posts-only' : 'no-collections-file');
  }
  if (entry.encrypted) throw new ExportError('encrypted');
  if (entry.method !== 0 && entry.method !== 8) throw new ExportError('unsupported');
  if (entry.compressedSize > INSTAGRAM_FILE_LIMITS.entryCompressedBytes) {
    throw new ExportError('too-large');
  }
  const packed = await entryData(file, entry);
  if (entry.method === 0) return new Uint8Array(await packed.arrayBuffer());
  if (!canInflate()) throw new ExportError('browser');
  return inflate(packed, 'deflate-raw', {
    maxBytes: INSTAGRAM_FILE_LIMITS.jsonBytes,
    inputBytes: entry.compressedSize,
    ratio: INSTAGRAM_FILE_LIMITS.ratio,
    graceBytes: INSTAGRAM_FILE_LIMITS.ratioGraceBytes,
    tooLarge: 'entry-too-large',
  });
}

/** Read the saved collections from an export file. Never throws for a bad file. */
export async function readInstagramExportFile(file: Blob): Promise<ExportRead> {
  try {
    if (file.size === 0) throw new ExportError('not-export');
    if (file.size > INSTAGRAM_FILE_LIMITS.fileBytes) throw new ExportError('file-too-large');
    const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    let bytes: Uint8Array;
    if (looksLikeZip(head)) {
      bytes = await readFromZip(file);
    } else {
      if (file.size > INSTAGRAM_FILE_LIMITS.jsonBytes) throw new ExportError('too-large');
      bytes = new Uint8Array(await file.arrayBuffer());
    }
    return { ok: true, collections: parseJson(bytes) };
  } catch (error) {
    if (error instanceof ExportError) return { ok: false, failure: error.failure };
    if (error instanceof PaprikaReadError)
      return { ok: false, failure: fromZipFailure(error.failure) };
    throw error;
  }
}

const MESSAGES: Readonly<Record<ExportFailure, string>> = {
  'not-export':
    'That file does not look like an Instagram export. Choose the .zip from Instagram, or the saved_collections.json file inside it.',
  'file-too-large': 'That file is too large. Ask Instagram for an export of Saved only.',
  'no-collections-file':
    'That export has no saved collections. Ask Instagram for Saved, in JSON format.',
  'saved-posts-only':
    'That file lists saved posts but not collections. Choose saved_collections.json, or the whole .zip.',
  corrupt: 'The file is damaged, or is not an Instagram export.',
  unsupported:
    'The file uses a zip feature we do not read. Ask Instagram for an export of Saved only.',
  encrypted: 'The file is protected with a password. We cannot read it.',
  'too-large': 'The collections file is too large to read.',
  ratio: 'The collections file unpacks to far more data than it should. It was not read.',
  'too-deep': 'The collections file is built in a way we do not read.',
  browser: 'This browser cannot unpack zip files. Choose the saved_collections.json file instead.',
};

/** A plain message for a file that could not be read. It repeats nothing from the file. */
export function describeExportFailure(failure: ExportFailure): string {
  return MESSAGES[failure];
}
