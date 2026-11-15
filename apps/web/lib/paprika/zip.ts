// A minimal zip directory reader. It knows what a Paprika export needs and
// nothing more: entries that are stored or deflated, a directory under 4 GB
// and under 65,535 entries. It reads the directory and the data in slices of
// a `Blob`, so a large file is never loaded whole. It never writes a file,
// and entry names are never used as paths.

import { PaprikaReadError } from './bounded';
import type { PaprikaFileLimits } from './limits';

export interface ZipEntry {
  name: string;
  /** 0 is stored. 8 is deflate. Other values are not read. */
  method: number;
  compressedSize: number;
  /** The unpacked size the directory claims. It is not trusted. */
  size: number;
  localOffset: number;
  encrypted: boolean;
}

const EOCD_SIGNATURE = 0x06054b50;
const DIRECTORY_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const EOCD_SIZE = 22;
const MAX_COMMENT = 0xffff;
const LOCAL_HEADER_SIZE = 30;

/** True when the first bytes are a zip's: a local header or an empty archive. */
export function looksLikeZip(head: Uint8Array): boolean {
  return (
    head[0] === 0x50 &&
    head[1] === 0x4b &&
    ((head[2] === 3 && head[3] === 4) || (head[2] === 5 && head[3] === 6))
  );
}

/** True when the first bytes are gzip's magic number. */
export function looksLikeGzip(head: Uint8Array): boolean {
  return head[0] === 0x1f && head[1] === 0x8b;
}

async function readSlice(file: Blob, start: number, end: number): Promise<DataView> {
  const buffer = await file.slice(start, end).arrayBuffer();
  return new DataView(buffer);
}

/** Find the end-of-directory record. Its comment must run exactly to the end of the file. */
function findEndRecord(view: DataView): number {
  for (let position = view.byteLength - EOCD_SIZE; position >= 0; position -= 1) {
    if (view.getUint32(position, true) !== EOCD_SIGNATURE) continue;
    const commentLength = view.getUint16(position + 20, true);
    if (position + EOCD_SIZE + commentLength === view.byteLength) return position;
  }
  return -1;
}

/**
 * Read the zip directory. Throws `PaprikaReadError` when the file is not a
 * zip this reader supports, or when the directory is damaged, too large, or
 * lists entries whose data overlap (a way to make a small file unpack to a
 * very large one).
 */
export async function readZipDirectory(file: Blob, limits: PaprikaFileLimits): Promise<ZipEntry[]> {
  if (file.size < EOCD_SIZE) throw new PaprikaReadError('not-paprika');

  const tailStart = Math.max(0, file.size - (EOCD_SIZE + MAX_COMMENT));
  const tail = await readSlice(file, tailStart, file.size);
  const end = findEndRecord(tail);
  if (end < 0) throw new PaprikaReadError('not-paprika');

  const entryCount = tail.getUint16(end + 10, true);
  const directorySize = tail.getUint32(end + 12, true);
  const directoryOffset = tail.getUint32(end + 16, true);
  // A value of all ones means the zip64 format, which holds more than a Paprika export can.
  if (entryCount === 0xffff || directorySize === 0xffffffff || directoryOffset === 0xffffffff) {
    throw new PaprikaReadError('unsupported');
  }
  if (entryCount > limits.directoryRecords) throw new PaprikaReadError('too-many-recipes');
  if (directorySize > limits.directoryBytes) throw new PaprikaReadError('corrupt');
  if (directoryOffset + directorySize > file.size) throw new PaprikaReadError('corrupt');

  const directory = await readSlice(file, directoryOffset, directoryOffset + directorySize);
  const decoder = new TextDecoder('utf-8');
  const entries: ZipEntry[] = [];
  let position = 0;
  for (let index = 0; index < entryCount; index += 1) {
    if (position + 46 > directory.byteLength) throw new PaprikaReadError('corrupt');
    if (directory.getUint32(position, true) !== DIRECTORY_SIGNATURE) {
      throw new PaprikaReadError('corrupt');
    }
    const flags = directory.getUint16(position + 8, true);
    const method = directory.getUint16(position + 10, true);
    const compressedSize = directory.getUint32(position + 20, true);
    const size = directory.getUint32(position + 24, true);
    const nameLength = directory.getUint16(position + 28, true);
    const extraLength = directory.getUint16(position + 30, true);
    const commentLength = directory.getUint16(position + 32, true);
    const localOffset = directory.getUint32(position + 42, true);
    const next = position + 46 + nameLength + extraLength + commentLength;
    if (next > directory.byteLength) throw new PaprikaReadError('corrupt');
    const nameBytes = new Uint8Array(directory.buffer, position + 46, nameLength);
    entries.push({
      name: decoder.decode(nameBytes),
      method,
      compressedSize,
      size,
      localOffset,
      encrypted: (flags & 1) !== 0,
    });
    position = next;
  }

  assertNoOverlap(entries, directoryOffset);
  return entries;
}

/**
 * Entries must be one after another. Two entries that share data, or an entry
 * that runs into the next, mean a crafted file.
 */
function assertNoOverlap(entries: readonly ZipEntry[], directoryOffset: number): void {
  const sorted = [...entries].sort((a, b) => a.localOffset - b.localOffset);
  let previousEnd = 0;
  for (const entry of sorted) {
    if (entry.localOffset < previousEnd) throw new PaprikaReadError('corrupt');
    previousEnd = entry.localOffset + LOCAL_HEADER_SIZE + entry.compressedSize;
    if (previousEnd > directoryOffset) throw new PaprikaReadError('corrupt');
  }
}

/** The packed bytes of one entry, as a slice of the file. Nothing is read until it is used. */
export async function entryData(file: Blob, entry: ZipEntry): Promise<Blob> {
  const header = await readSlice(file, entry.localOffset, entry.localOffset + LOCAL_HEADER_SIZE);
  if (header.byteLength < LOCAL_HEADER_SIZE || header.getUint32(0, true) !== LOCAL_SIGNATURE) {
    throw new PaprikaReadError('corrupt');
  }
  const nameLength = header.getUint16(26, true);
  const extraLength = header.getUint16(28, true);
  const start = entry.localOffset + LOCAL_HEADER_SIZE + nameLength + extraLength;
  const end = start + entry.compressedSize;
  if (end > file.size) throw new PaprikaReadError('corrupt');
  return file.slice(start, end);
}
