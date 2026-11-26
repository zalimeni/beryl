// GENERATED from packages/core/src/groceries/token.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// Device tokens for the grocery-sync endpoints. Pure apart from the Web
// Crypto digest, which has no side effects.
//
// A token is "bgs_" plus 43 base64url characters: 32 random bytes, 256 bits.
// Only its SHA-256 hash is stored. A plain hash is enough here, with no
// salt or slow key derivation, because the token is random and long: there
// is no dictionary to try and nothing to gain from a guess. The database
// looks the device up by hash, so no comparison of secrets happens in code.

/** The fixed start of every device token. It helps secret scanners find leaks. */
export const DEVICE_TOKEN_PREFIX = 'bgs_';

/** Random bytes in a token. */
export const DEVICE_TOKEN_BYTES = 32;

const DEVICE_TOKEN_PATTERN = /^bgs_[A-Za-z0-9_-]{43}$/;

/** True when `token` has the shape of a device token. Says nothing about validity. */
export function isDeviceTokenShape(token: string): boolean {
  return DEVICE_TOKEN_PATTERN.test(token);
}

/** Build a token from 32 random bytes. The caller supplies the randomness. */
export function formatDeviceToken(bytes: Uint8Array): string {
  if (bytes.length !== DEVICE_TOKEN_BYTES) {
    throw new Error(`a device token needs exactly ${DEVICE_TOKEN_BYTES} random bytes`);
  }
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const base64url = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return DEVICE_TOKEN_PREFIX + base64url;
}

/** Lowercase hex SHA-256 of the token's UTF-8 bytes. This is what the database stores. */
export async function hashDeviceToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * The token from an `Authorization: Bearer <token>` header, or null when the
 * header is missing, uses another scheme, or does not hold a token shape.
 */
export function bearerToken(header: string | null): string | null {
  if (header === null) return null;
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header.trim());
  const token = match?.[1];
  return token !== undefined && isDeviceTokenShape(token) ? token : null;
}
