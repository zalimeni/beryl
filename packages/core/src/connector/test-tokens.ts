// Test helper: make signing keys and sign tokens like Supabase Auth does.
// Used only by the connector tests. Not vendored.

import type { Jwk } from './jwt';

export const ISSUER = 'https://project.example.test/auth/v1';
export const NOW = 1_800_000_000;
export const USER_ID = '11111111-2222-4333-8444-555555555555';

export interface TestKey {
  kid: string;
  alg: 'ES256' | 'RS256';
  publicJwk: Jwk;
  privateKey: Awaited<ReturnType<typeof crypto.subtle.importKey>>;
}

export async function makeKey(alg: 'ES256' | 'RS256', kid = `${alg}-key`): Promise<TestKey> {
  const params =
    alg === 'ES256'
      ? { name: 'ECDSA', namedCurve: 'P-256' }
      : {
          name: 'RSASSA-PKCS1-v1_5',
          modulusLength: 2048,
          publicExponent: new Uint8Array([1, 0, 1]),
          hash: 'SHA-256',
        };
  const pair = (await crypto.subtle.generateKey(params, true, ['sign', 'verify'])) as {
    publicKey: TestKey['privateKey'];
    privateKey: TestKey['privateKey'];
  };
  const exported = (await crypto.subtle.exportKey('jwk', pair.publicKey)) as Jwk;
  return {
    kid,
    alg,
    publicJwk: { ...exported, kid, alg, use: 'sig' },
    privateKey: pair.privateKey,
  };
}

function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function encodeJson(value: unknown): string {
  return base64Url(new TextEncoder().encode(JSON.stringify(value)));
}

export function validClaims(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    iss: ISSUER,
    aud: 'authenticated',
    sub: USER_ID,
    role: 'authenticated',
    client_id: 'client-abc',
    exp: NOW + 3600,
    iat: NOW - 10,
    ...overrides,
  };
}

export async function signToken(
  key: TestKey,
  claims: Record<string, unknown> = validClaims(),
  header: Record<string, unknown> = { alg: key.alg, kid: key.kid, typ: 'JWT' },
): Promise<string> {
  const input = `${encodeJson(header)}.${encodeJson(claims)}`;
  const params =
    key.alg === 'ES256' ? { name: 'ECDSA', hash: 'SHA-256' } : { name: 'RSASSA-PKCS1-v1_5' };
  const signature = await crypto.subtle.sign(
    params,
    key.privateKey,
    new TextEncoder().encode(input),
  );
  return `${input}.${base64Url(new Uint8Array(signature))}`;
}
