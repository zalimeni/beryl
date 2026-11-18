// GENERATED from packages/core/src/connector/jwt.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// Check a Supabase Auth access token for the connector. No side effects:
// the signing keys come from `getKey`, and the clock from `nowSeconds`.
//
// Supabase signs access tokens with the project's asymmetric signing key
// (ES256 or RS256) and publishes the public keys at
// `<issuer>/.well-known/jwks.json`. This file verifies the signature with
// Web Crypto, which Deno and Node both provide, so the Edge Function needs
// no JWT library. It accepts only:
//
// - alg ES256 or RS256, with a `kid` the key set holds, and a key whose type
//   matches the alg (no HS256, no `none`, no key from the token itself);
// - `iss` equal to the project's Auth URL, and `aud` holding the expected
//   audience ("authenticated");
// - an unexpired token (`exp`), not used before `nbf` or `iat`;
// - `role` "authenticated", a UUID `sub`, and not an anonymous user;
// - a `client_id`, so the token came from the OAuth server (a connector),
//   not from a web-app session.

/** Who the token belongs to. */
export interface AccessClaims {
  /** The Supabase user id (`sub`). */
  readonly userId: string;
  /** The OAuth client the token was issued to (`client_id`). */
  readonly clientId: string;
  /** Expiry, in seconds since the epoch. */
  readonly expiresAt: number;
}

/** The members of a public JSON Web Key that this file reads. */
export interface Jwk {
  kty?: string;
  kid?: string;
  alg?: string;
  use?: string;
  key_ops?: string[];
  crv?: string;
  x?: string;
  y?: string;
  n?: string;
  e?: string;
}

/** A public signing key by id, or null when the key set has no such key. */
export type KeyLookup = (kid: string) => Promise<Jwk | null>;

type VerifyKey = Awaited<ReturnType<typeof crypto.subtle.importKey>>;

export interface VerifyOptions {
  /** The Auth URL, such as `https://<project-ref>.supabase.co/auth/v1`. */
  readonly issuer: string;
  /** The audience the token must carry. Supabase uses "authenticated". */
  readonly audience: string;
  /** The time now, in seconds since the epoch. */
  readonly nowSeconds: number;
  readonly getKey: KeyLookup;
}

/** The token is not acceptable. `reason` is safe to log; it holds no token text. */
export class TokenError extends Error {
  constructor(readonly reason: string) {
    super(`invalid token: ${reason}`);
    this.name = 'TokenError';
  }
}

/** Seconds of clock difference allowed between Supabase Auth and this server. */
export const CLOCK_SKEW_SECONDS = 30;

/** Longest token accepted, in characters. Real tokens are about 1 KB. */
export const MAX_TOKEN_LENGTH = 8192;

const SEGMENT = /^[A-Za-z0-9_-]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Alg = 'ES256' | 'RS256';

/** Verify `token` and return its claims, or throw TokenError. */
export async function verifyAccessToken(
  token: string,
  options: VerifyOptions,
): Promise<AccessClaims> {
  if (token.length === 0 || token.length > MAX_TOKEN_LENGTH) throw new TokenError('length');
  const parts = token.split('.');
  if (parts.length !== 3 || !parts.every((part) => SEGMENT.test(part))) {
    throw new TokenError('format');
  }
  const [headerPart, payloadPart, signaturePart] = parts as [string, string, string];

  const header = decodeJsonSegment(headerPart);
  const alg = header['alg'];
  if (alg !== 'ES256' && alg !== 'RS256') throw new TokenError('alg');
  if ('crit' in header) throw new TokenError('crit');
  const kid = header['kid'];
  if (typeof kid !== 'string' || kid === '') throw new TokenError('kid');

  const jwk = await options.getKey(kid);
  if (jwk === null) throw new TokenError('unknown key');
  const key = await importVerifyKey(jwk, alg);

  const signature = decodeBase64Url(signaturePart);
  if (alg === 'ES256' && signature.length !== 64) throw new TokenError('signature');
  const signed = new TextEncoder().encode(`${headerPart}.${payloadPart}`);
  const valid = await crypto.subtle.verify(verifyParams(alg), key, signature, signed);
  if (!valid) throw new TokenError('signature');

  return checkClaims(decodeJsonSegment(payloadPart), options);
}

/** The claim checks, after the signature is good. */
function checkClaims(claims: Record<string, unknown>, options: VerifyOptions): AccessClaims {
  const now = options.nowSeconds;
  if (claims['iss'] !== options.issuer) throw new TokenError('iss');

  const aud = claims['aud'];
  const audiences = Array.isArray(aud) ? aud : [aud];
  if (!audiences.includes(options.audience)) throw new TokenError('aud');

  const exp = claims['exp'];
  if (typeof exp !== 'number' || !Number.isFinite(exp)) throw new TokenError('exp');
  if (exp <= now - CLOCK_SKEW_SECONDS) throw new TokenError('expired');
  for (const name of ['nbf', 'iat'] as const) {
    const value = claims[name];
    if (value === undefined) continue;
    if (typeof value !== 'number' || value > now + CLOCK_SKEW_SECONDS) throw new TokenError(name);
  }

  if (claims['role'] !== 'authenticated') throw new TokenError('role');
  if (claims['is_anonymous'] === true) throw new TokenError('anonymous');
  const sub = claims['sub'];
  if (typeof sub !== 'string' || !UUID.test(sub)) throw new TokenError('sub');
  const clientId = claims['client_id'];
  if (typeof clientId !== 'string' || clientId === '' || clientId.length > 255) {
    throw new TokenError('client_id');
  }
  return { userId: sub, clientId, expiresAt: exp };
}

function verifyParams(alg: Alg): { name: string; hash?: string } {
  return alg === 'ES256' ? { name: 'ECDSA', hash: 'SHA-256' } : { name: 'RSASSA-PKCS1-v1_5' };
}

/**
 * Import a public key for `alg`. The key's type must match the alg, and
 * its own `alg`, `use`, and `key_ops`, when set, must allow this use. Only
 * the public members are passed to Web Crypto.
 */
async function importVerifyKey(jwk: Jwk, alg: Alg): Promise<VerifyKey> {
  if (jwk.alg !== undefined && jwk.alg !== alg) throw new TokenError('key alg');
  if (jwk.use !== undefined && jwk.use !== 'sig') throw new TokenError('key use');
  if (jwk.key_ops !== undefined && !jwk.key_ops.includes('verify')) {
    throw new TokenError('key ops');
  }
  try {
    if (alg === 'ES256') {
      if (jwk.kty !== 'EC' || jwk.crv !== 'P-256') throw new TokenError('key type');
      return await crypto.subtle.importKey(
        'jwk',
        { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y },
        { name: 'ECDSA', namedCurve: 'P-256' },
        false,
        ['verify'],
      );
    }
    if (jwk.kty !== 'RSA') throw new TokenError('key type');
    return await crypto.subtle.importKey(
      'jwk',
      { kty: 'RSA', n: jwk.n, e: jwk.e },
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
  } catch (error) {
    if (error instanceof TokenError) throw error;
    throw new TokenError('key import');
  }
}

function decodeBase64Url(segment: string): Uint8Array<ArrayBuffer> {
  const base64 = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  let binary: string;
  try {
    binary = atob(padded);
  } catch {
    throw new TokenError('base64');
  }
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function decodeJsonSegment(segment: string): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(decodeBase64Url(segment)));
  } catch (error) {
    if (error instanceof TokenError) throw error;
    throw new TokenError('json');
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new TokenError('json');
  }
  return value as Record<string, unknown>;
}
