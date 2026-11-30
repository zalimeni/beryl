import { describe, expect, it } from 'vitest';
import { hashShareToken, newShareToken, shareUrl, TOKEN_LENGTH } from './token';

describe('newShareToken', () => {
  it('is 43 base64url characters (256 bits)', () => {
    const token = newShareToken();
    expect(token).toHaveLength(TOKEN_LENGTH);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('never repeats', () => {
    const tokens = new Set(Array.from({ length: 500 }, newShareToken));
    expect(tokens.size).toBe(500);
  });
});

describe('hashShareToken', () => {
  it.each([
    ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
    ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
  ])('SHA-256 hex of %j', (input, expected) => {
    expect(hashShareToken(input)).toBe(expected);
  });

  it('is lowercase hex of 64 characters and does not contain the token', () => {
    const token = newShareToken();
    const hash = hashShareToken(token);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain(token);
  });
});

describe('shareUrl', () => {
  it.each([
    ['https', 'beryl.example', 'https://beryl.example/s/T'],
    ['http', 'localhost:3000', 'http://localhost:3000/s/T'],
    [null, 'beryl.example', 'https://beryl.example/s/T'],
    ['javascript', 'beryl.example', 'https://beryl.example/s/T'],
    ['https', null, null],
    ['https', 'evil.example/path', null],
    ['https', 'a b', null],
    ['https', 'user@evil.example', null],
  ])('%s %s', (protocol, host, expected) => {
    expect(shareUrl(protocol, host, 'T')).toBe(expected);
  });
});
