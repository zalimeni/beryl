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
