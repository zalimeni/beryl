import { createHash } from 'node:crypto';

/**
 * How the second real-line capture was split into a tuning half and a blind
 * half. The rule looks at one line only, so adding or removing other lines
 * never moves a line from one half to the other.
 *
 * 1. Normalise the cleaned line: trim it, collapse white space to single
 *    spaces, and lowercase it.
 * 2. Take the SHA-256 hash of the UTF-8 bytes.
 * 3. If the first byte is even, the line is in the tuning half. If it is
 *    odd, the line is in the blind half.
 */
export type Half = 'tune' | 'blind';

export function normalizeForSplit(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function halfOf(text: string): Half {
  const first = createHash('sha256').update(normalizeForSplit(text)).digest()[0] ?? 0;
  return first % 2 === 0 ? 'tune' : 'blind';
}

/**
 * A split with any share, for the lines that come from app corrections.
 * It is a second rule, beside `halfOf`, which stays as it is for the second
 * real capture.
 *
 * 1. Normalise the cleaned line as `normalizeForSplit` does.
 * 2. Take the SHA-256 hash of the UTF-8 bytes.
 * 3. Read the first four bytes as an unsigned big-endian number, and divide
 *    by 2^32. A value below `tuneShare` puts the line in the tuning share.
 *    Every other line is in the blind share.
 *
 * With `tuneShare` 0.8, about 80 percent of lines go to tuning.
 */
export function shareOf(text: string, tuneShare: number): Half {
  if (!(tuneShare > 0 && tuneShare < 1)) {
    throw new RangeError('tuneShare must be between 0 and 1');
  }
  const digest = createHash('sha256').update(normalizeForSplit(text)).digest();
  return digest.readUInt32BE(0) / 2 ** 32 < tuneShare ? 'tune' : 'blind';
}

/** The share of corrected lines that goes to `corrections-tune`. The rest is blind. */
export const CORRECTIONS_TUNE_SHARE = 0.8;
