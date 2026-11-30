// The share-link token. Pure apart from the random source.
//
// A token is 32 random bytes (256 bits) from the platform's CSPRNG, written
// as base64url: 43 characters. It is never derived from a recipe. The
// database keeps only the SHA-256 hash, as lowercase hex, so a leaked
// database does not give out working links.

import { createHash, randomBytes } from 'node:crypto';

/** Bytes of randomness in a token. 32 bytes is 256 bits. */
export const TOKEN_BYTES = 32;

/** Length of a token as base64url with no padding. */
export const TOKEN_LENGTH = 43;

/** The longest token text the app sends to the database. Longer text is cut. */
export const MAX_TOKEN_TEXT = 200;

export function newShareToken(): string {
  return randomBytes(TOKEN_BYTES).toString('base64url');
}

export function hashShareToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/** The path of the public page for a token. */
export function sharePath(token: string): string {
  return `/s/${token}`;
}

/**
 * The full address of a share link, or null when the host is not plain. The
 * host comes from request headers, so it is checked: letters, digits, dots,
 * hyphens, and a port only.
 */
export function shareUrl(
  protocol: string | null,
  host: string | null,
  token: string,
): string | null {
  if (host === null || !/^[a-z0-9.-]+(:\d{1,5})?$/i.test(host)) return null;
  const scheme = protocol === 'http' ? 'http' : 'https';
  return `${scheme}://${host}${sharePath(token)}`;
}
