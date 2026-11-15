// Read a stream into memory with a size cap and a zip-bomb guard. Browser and
// Node 22 both have the streams used here, so the same code is tested in Node.

import type { ReadFailure } from './messages';

/** A file or entry could not be read. `failure` says why. */
export class PaprikaReadError extends Error {
  constructor(readonly failure: ReadFailure) {
    super(`paprika read failed: ${failure}`);
    this.name = 'PaprikaReadError';
  }
}

export interface Bound {
  /** The most bytes allowed. */
  maxBytes: number;
  /** The size of what is being unpacked. */
  inputBytes: number;
  ratio: number;
  /** The ratio is checked only once the output is over this size. */
  graceBytes: number;
  /** The failure to report when `maxBytes` is passed. */
  tooLarge: ReadFailure;
}

function join(chunks: Uint8Array[], total: number): Uint8Array {
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

/**
 * Collect a stream. It stops, and cancels the stream, as soon as the output
 * is over `maxBytes`, or over `ratio` times the input once past the grace
 * size. The check runs on the bytes as they come out, so a hostile file
 * cannot make the browser unpack more than the cap before it is stopped.
 * A stream that fails (damaged data) is reported as `corrupt`.
 */
export async function readBounded(
  stream: ReadableStream<Uint8Array>,
  bound: Bound,
): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > bound.maxBytes) throw new PaprikaReadError(bound.tooLarge);
      if (total > bound.graceBytes && total > bound.inputBytes * bound.ratio) {
        throw new PaprikaReadError('ratio');
      }
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    if (error instanceof PaprikaReadError) throw error;
    throw new PaprikaReadError('corrupt');
  }
  return join(chunks, total);
}

/** Unpack bytes with `DecompressionStream`, within the bound. */
export function inflate(
  bytes: Blob | Uint8Array,
  format: 'gzip' | 'deflate-raw',
  bound: Bound,
): Promise<Uint8Array> {
  const source = bytes instanceof Blob ? bytes : new Blob([bytes as Uint8Array<ArrayBuffer>]);
  let stream: ReadableStream<Uint8Array>;
  try {
    stream = source.stream().pipeThrough(new DecompressionStream(format));
  } catch {
    // An old browser: no DecompressionStream, or no "deflate-raw".
    return Promise.reject(new PaprikaReadError('browser'));
  }
  return readBounded(stream, bound);
}

/** True when this browser can unpack both formats the export uses. */
export function canInflate(): boolean {
  if (typeof DecompressionStream === 'undefined') return false;
  try {
    new DecompressionStream('gzip');
    new DecompressionStream('deflate-raw');
    return true;
  } catch {
    return false;
  }
}
