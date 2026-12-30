import { beforeEach, describe, expect, it } from 'vitest';
import {
  forgetSignedUrls,
  keepUrl,
  keptUrl,
  SIGNED_URL_CACHE_MAX,
  SIGNED_URL_REUSE_SECONDS,
  SIGNED_URL_SECONDS,
} from './signed-url-cache';

const START = 1_000_000;
const REUSE = SIGNED_URL_REUSE_SECONDS * 1000;

beforeEach(forgetSignedUrls);

describe('the signed address cache', () => {
  it.each([
    ['at once', 0, 'u'],
    ['just before the reuse time', REUSE - 1, 'u'],
    ['at the reuse time', REUSE, null],
    ['after the address has run out', SIGNED_URL_SECONDS * 1000, null],
    ['when the clock went back', -1, null],
  ])('answers %s', (_name, later, expected) => {
    keepUrl('a', 'u', START);
    expect(keptUrl('a', START + later)).toBe(expected);
  });

  it('knows nothing about another path', () => {
    keepUrl('a', 'u', START);
    expect(keptUrl('b', START)).toBeNull();
  });

  it('drops the oldest address past the limit', () => {
    for (let i = 0; i <= SIGNED_URL_CACHE_MAX; i += 1) keepUrl(`p${i}`, 'u', START);
    expect(keptUrl('p0', START)).toBeNull();
    expect(keptUrl('p1', START)).toBe('u');
    expect(keptUrl(`p${SIGNED_URL_CACHE_MAX}`, START)).toBe('u');
  });
});
