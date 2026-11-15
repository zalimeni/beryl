// Build tiny Paprika archives for tests. Test code only: a zip writer that
// can write stored and deflated entries, and a gzip helper.

import { deflateRawSync, gzipSync } from 'node:zlib';

export interface TestEntry {
  name: string;
  /** The bytes to store as the entry's packed data. */
  data: Uint8Array;
  method?: 0 | 8;
  /** Set the "encrypted" flag. */
  encrypted?: boolean;
}

/** One `.paprikarecipe`: gzip-compressed JSON. */
export function recipeGzip(recipe: unknown): Uint8Array {
  return new Uint8Array(gzipSync(Buffer.from(JSON.stringify(recipe), 'utf8')));
}

export function entryFor(name: string, recipe: unknown, method: 0 | 8 = 0): TestEntry {
  const gzip = recipeGzip(recipe);
  return {
    name,
    method,
    data: method === 8 ? new Uint8Array(deflateRawSync(gzip)) : gzip,
  };
}

export function buildZip(entries: readonly TestEntry[], comment = ''): Uint8Array {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(entry.encrypted ? 1 : 0, 6);
    local.writeUInt16LE(entry.method ?? 0, 8);
    local.writeUInt32LE(entry.data.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    parts.push(local, name, Buffer.from(entry.data));

    const record = Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50, 0);
    record.writeUInt16LE(20, 4);
    record.writeUInt16LE(20, 6);
    record.writeUInt16LE(entry.encrypted ? 1 : 0, 8);
    record.writeUInt16LE(entry.method ?? 0, 10);
    record.writeUInt32LE(entry.data.length, 20);
    record.writeUInt32LE(entry.data.length, 24);
    record.writeUInt16LE(name.length, 28);
    record.writeUInt32LE(offset, 42);
    directory.push(record, name);
    offset += 30 + name.length + entry.data.length;
  }
  const directoryBytes = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  const commentBytes = Buffer.from(comment, 'utf8');
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directoryBytes.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(commentBytes.length, 20);
  return new Uint8Array(Buffer.concat([...parts, directoryBytes, end, commentBytes]));
}

export const asBlob = (bytes: Uint8Array): Blob => new Blob([bytes as Uint8Array<ArrayBuffer>]);
