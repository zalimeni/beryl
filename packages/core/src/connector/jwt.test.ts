import { beforeAll, describe, expect, it } from 'vitest';
import { TokenError, verifyAccessToken, type Jwk } from './jwt';
import {
  encodeJson,
  ISSUER,
  makeKey,
  NOW,
  signToken,
  USER_ID,
  validClaims,
  type TestKey,
} from './test-tokens';

let es: TestKey;
let rs: TestKey;
let other: TestKey;

beforeAll(async () => {
  [es, rs, other] = await Promise.all([makeKey('ES256'), makeKey('RS256'), makeKey('ES256', 'x')]);
});

function options(keys: Record<string, Jwk> = { [es.kid]: es.publicJwk, [rs.kid]: rs.publicJwk }) {
  return {
    issuer: ISSUER,
    audience: 'authenticated',
    nowSeconds: NOW,
    getKey: async (kid: string) => keys[kid] ?? null,
  };
}

describe('verifyAccessToken', () => {
  it.each(['ES256', 'RS256'] as const)('accepts a good %s token', async (alg) => {
    const token = await signToken(alg === 'ES256' ? es : rs);
    await expect(verifyAccessToken(token, options())).resolves.toEqual({
      userId: USER_ID,
      clientId: 'client-abc',
      expiresAt: NOW + 3600,
    });
  });

  it('accepts an audience list that holds the audience', async () => {
    const token = await signToken(es, validClaims({ aud: ['other', 'authenticated'] }));
    await expect(verifyAccessToken(token, options())).resolves.toMatchObject({ userId: USER_ID });
  });

  it.each([
    ['wrong issuer', { iss: 'https://evil.example.test/auth/v1' }, 'iss'],
    ['issuer with a trailing slash', { iss: `${ISSUER}/` }, 'iss'],
    ['wrong audience', { aud: 'anon' }, 'aud'],
    ['no audience', { aud: undefined }, 'aud'],
    ['expired', { exp: NOW - 31 }, 'expired'],
    ['no expiry', { exp: undefined }, 'exp'],
    ['expiry as text', { exp: String(NOW + 60) }, 'exp'],
    ['not valid yet', { nbf: NOW + 120 }, 'nbf'],
    ['issued in the future', { iat: NOW + 120 }, 'iat'],
    ['anon role', { role: 'anon' }, 'role'],
    ['service role', { role: 'service_role' }, 'role'],
    ['anonymous user', { is_anonymous: true }, 'anonymous'],
    ['no subject', { sub: undefined }, 'sub'],
    ['subject not a uuid', { sub: 'admin' }, 'sub'],
    ['web session token, no client_id', { client_id: undefined }, 'client_id'],
    ['empty client_id', { client_id: '' }, 'client_id'],
  ])('refuses a token with %s', async (_name, overrides, reason) => {
    const token = await signToken(es, validClaims(overrides));
    await expect(verifyAccessToken(token, options())).rejects.toMatchObject({ reason });
  });

  it('allows a small clock difference on expiry', async () => {
    const token = await signToken(es, validClaims({ exp: NOW - 5 }));
    await expect(verifyAccessToken(token, options())).resolves.toMatchObject({ userId: USER_ID });
  });

  it.each([
    ['alg none', { alg: 'none', kid: 'ES256-key' }, 'alg'],
    ['alg HS256', { alg: 'HS256', kid: 'ES256-key' }, 'alg'],
    ['no kid', { alg: 'ES256' }, 'kid'],
    ['unknown kid', { alg: 'ES256', kid: 'nope' }, 'unknown key'],
    ['crit header', { alg: 'ES256', kid: 'ES256-key', crit: ['exp'] }, 'crit'],
    ['RS256 header on an EC key', { alg: 'RS256', kid: 'ES256-key' }, 'key alg'],
  ])('refuses a header with %s', async (_name, header, reason) => {
    const token = await signToken(es, validClaims(), header);
    await expect(verifyAccessToken(token, options())).rejects.toMatchObject({ reason });
  });

  it('refuses a token signed by a key the set does not hold under that kid', async () => {
    const token = await signToken(other, validClaims(), { alg: 'ES256', kid: es.kid });
    await expect(verifyAccessToken(token, options())).rejects.toMatchObject({
      reason: 'signature',
    });
  });

  it('refuses a token whose claims were changed after signing', async () => {
    const token = await signToken(es);
    const [header, , signature] = token.split('.');
    const forged = `${header}.${encodeJson(validClaims({ sub: '99999999-2222-4333-8444-555555555555' }))}.${signature}`;
    await expect(verifyAccessToken(forged, options())).rejects.toMatchObject({
      reason: 'signature',
    });
  });

  it('refuses a key whose type does not match the alg', async () => {
    const rsaWithoutAlg = { ...rs.publicJwk };
    delete rsaWithoutAlg.alg;
    const token = await signToken(es, validClaims(), { alg: 'ES256', kid: 'k' });
    await expect(verifyAccessToken(token, options({ k: rsaWithoutAlg }))).rejects.toMatchObject({
      reason: 'key type',
    });
  });

  it('refuses a key marked for encryption', async () => {
    const token = await signToken(es);
    const keys = { [es.kid]: { ...es.publicJwk, use: 'enc' } };
    await expect(verifyAccessToken(token, options(keys))).rejects.toMatchObject({
      reason: 'key use',
    });
  });

  it.each([
    ['empty', '', 'length'],
    ['two parts', 'a.b', 'format'],
    ['bad characters', 'a.b.c$', 'format'],
    ['not JSON', 'aGVsbG8.aGVsbG8.aGVsbG8', 'json'],
    ['too long', 'a'.repeat(9000), 'length'],
  ])('refuses a malformed token: %s', async (_name, token, reason) => {
    await expect(verifyAccessToken(token, options())).rejects.toMatchObject({ reason });
  });

  it('throws only TokenError for a bad token', async () => {
    await expect(verifyAccessToken('x.y.z', options())).rejects.toBeInstanceOf(TokenError);
  });
});
