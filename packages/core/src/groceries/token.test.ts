import { describe, expect, it } from 'vitest';
import {
  bearerToken,
  DEVICE_TOKEN_BYTES,
  formatDeviceToken,
  hashDeviceToken,
  isDeviceTokenShape,
} from './token';

// Fixed bytes, so the fixtures are stable. Not a real token.
const ZEROS = new Uint8Array(DEVICE_TOKEN_BYTES);
const ZERO_TOKEN = `bgs_${'A'.repeat(43)}`;
const FF_TOKEN = `bgs_${'_'.repeat(42)}8`;

describe('formatDeviceToken', () => {
  it.each([
    [ZEROS, ZERO_TOKEN],
    [new Uint8Array(DEVICE_TOKEN_BYTES).fill(0xff), FF_TOKEN],
  ])('formats 32 bytes', (bytes, expected) => {
    expect(formatDeviceToken(bytes)).toBe(expected);
    expect(isDeviceTokenShape(expected)).toBe(true);
  });

  it.each([0, 16, 31, 33])('refuses %i bytes', (length) => {
    expect(() => formatDeviceToken(new Uint8Array(length))).toThrow(/32 random bytes/);
  });
});

describe('hashDeviceToken', () => {
  it.each([
    ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
    ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
  ])('hashes %j as SHA-256 hex', async (input, expected) => {
    expect(await hashDeviceToken(input)).toBe(expected);
  });

  it('gives 64 lowercase hex characters for a token', async () => {
    expect(await hashDeviceToken(ZERO_TOKEN)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('bearerToken', () => {
  it.each([
    [`Bearer ${ZERO_TOKEN}`, ZERO_TOKEN],
    [`bearer   ${ZERO_TOKEN} `, ZERO_TOKEN],
    [null, null],
    ['', null],
    [ZERO_TOKEN, null],
    [`Basic ${ZERO_TOKEN}`, null],
    ['Bearer ', null],
    ['Bearer not-a-token', null],
    [`Bearer ${ZERO_TOKEN}x`, null],
    [`Bearer ${ZERO_TOKEN} extra`, null],
    ['Bearer eyJhbGciOiJIUzI1NiJ9.e30.sig', null],
  ])('%j gives %j', (header, expected) => {
    expect(bearerToken(header)).toBe(expected);
  });
});
